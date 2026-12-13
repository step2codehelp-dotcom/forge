"""forge-tex: turns a Forge paper's LaTeX into a PDF with the Tectonic engine, for Forge's API.

A separate Render service (render.yaml), so a compile never takes memory from forge-api.
Only the Python standard library: nothing to install besides Tectonic (build.sh downloads it).

  GET  /health   -> {"status": "ok", "engine": "Tectonic 0.17.0"}
  POST /compile  -> Authorization: Bearer <TEX_TOKEN>
                    {"files": {"paper.tex": "...", "refs.bib": "..."}, "main": "paper.tex"}
                 <- {"ok": true, "pdf": "<base64>", "pages": 4, "seconds": 9.1, "problems": [...]}
                 <- {"ok": false, "message": "...", "problems": [...], "seconds": 3.2}

Safety: Tectonic's --untrusted turns off shell escape, but a document can still name any file on the
machine. So documents that name a file outside their own folder are refused, the engine runs in an
empty folder with a bare environment, and this process keeps only a hash of TEX_TOKEN in its own
environment (a document that reads /proc cannot find the token). Nothing secret is on this service.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.environ.get("TEX_ENGINE") or os.path.join(HERE, "tectonic")
CACHE = os.environ.get("TECTONIC_CACHE_DIR") or os.path.join(HERE, "cache")
MAX_BODY = 2_000_000        # bytes of JSON
MAX_FILES = 12
MAX_PDF = 15_000_000        # bytes
TIMEOUT_S = 150             # one compile (bibtex and reruns included)
WAITING_MAX = 3             # compiles waiting for the one that is running; more get "busy"

NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(tex|bib|sty|cls|bst|bbx|cbx|def|cfg|clo)$")
# TeX commands that read a file named outside the document's folder (an absolute path, a home folder, a drive
# letter, a network path or ".."), and commands that open, write or run things. Forge's own paper.tex never has
# them (the model's text is escaped), so only a hand-made request is refused. --untrusted and the bare
# environment are the real protection; this only makes it harder.
OUTSIDE = re.compile(
    r"\\(?:input|include|InputIfFileExists|IfFileExists|includegraphics|includepdf|lstinputlisting|verbatiminput|VerbatimInput"
    r"|bibliography|addbibresource|usepackage|RequirePackage|documentclass|LoadClass|font)(?![A-Za-z])[^\n]{0,120}?[{\[\s=,]\s*"
    r"(?:/|~|[A-Za-z]:[\\/]|\\\\|\.\.[\\/])"
    r"|\\(?:openin|openout|write18|directlua|ShellEscape|immediate\s*\\write)(?![A-Za-z])")

_run = threading.Semaphore(1)        # one compile at a time: the free plan has 512 MB
_waiting = 0
_lock = threading.Lock()


def _seal_token() -> None:
    """Re-run this server with a hash of TEX_TOKEN in place of the token itself."""
    token = os.environ.pop("TEX_TOKEN", "")
    if token:
        os.environ["TEX_TOKEN_SHA256"] = hashlib.sha256(token.encode()).hexdigest()
        if os.name == "posix":   # Linux keeps a process's starting environment in /proc; start afresh without it
            os.execve(sys.executable, [sys.executable, os.path.abspath(__file__), *sys.argv[1:]], dict(os.environ))


def token_ok(header: str) -> bool:
    want = os.environ.get("TEX_TOKEN_SHA256", "")
    given = header[7:] if header.startswith("Bearer ") else ""
    return bool(want and given) and hmac.compare_digest(hashlib.sha256(given.encode()).hexdigest(), want)


def check_files(files: object, main: object) -> str:
    """The reason a request is refused, or "" when it can be compiled."""
    if not isinstance(files, dict) or not files or len(files) > MAX_FILES:
        return f"Send 1 to {MAX_FILES} files."
    if not isinstance(main, str) or main not in files or not main.endswith(".tex"):
        return "main must be one of the .tex files."
    for name, text in files.items():
        if not isinstance(name, str) or not NAME.match(name) or not isinstance(text, str):
            return f"Not an allowed file: {str(name)[:80]}"
        hit = OUTSIDE.search(text)
        if hit:
            return f"{name} names a file outside its own folder or a forbidden command ({hit.group(0).strip()[:40]})."
    return ""


def engine_version() -> str:
    try:
        out = subprocess.run([ENGINE, "--version"], capture_output=True, text=True, timeout=20)
        return out.stdout.strip() or "Tectonic"
    except (OSError, subprocess.SubprocessError):
        return "missing"


# Lines of the engine's output and log that the author should see.
_ERROR = re.compile(r"^(?:error: (?P<e>.+)|! (?P<t>.+))$")
_LINE = re.compile(r"^l\.(\d+)")
_WARN = re.compile(r"(?:LaTeX|Package \w+) Warning: (.+?)(?: on input line (\d+))?\.?$")


def problems_from(output: str, log: str) -> list[dict]:
    """Errors and the warnings worth reading (undefined references and citations, overfull boxes)."""
    out: list[dict] = []
    seen: set[str] = set()

    def add(level: str, message: str, line: int | None = None) -> None:
        message = " ".join(message.split())[:300]
        if message and message not in seen and len(out) < 40:
            seen.add(message)
            out.append({"level": level, "message": message, "line": line})

    lines = log.splitlines()
    for i, l in enumerate(lines):
        m = _ERROR.match(l)
        if m and m.group("t"):
            at = next((int(x.group(1)) for x in (_LINE.match(n) for n in lines[i + 1:i + 8]) if x), None)
            add("error", m.group("t"), at)
            continue
        w = _WARN.search(l)
        if w and re.search(r"undefined|multiply defined|There were|Rerun", w.group(1)) and "Rerun" not in w.group(1):
            add("warning", w.group(1), int(w.group(2)) if w.group(2) else None)
    overfull = sum(1 for l in lines if l.startswith("Overfull \\hbox"))
    if overfull:
        add("warning", f"{overfull} line{'s' if overfull > 1 else ''} stick out into the margin (overfull boxes)")
    for l in output.splitlines():
        m = _ERROR.match(l.strip())
        if m and m.group("e") and "Fontconfig" not in l:
            add("error", m.group("e"))
    return out


_PAGES = re.compile(rb"/Type\s*/Pages\b[^>]*?/Count\s+(\d+)|/Count\s+(\d+)[^>]*?/Type\s*/Pages\b")


def pdf_pages(pdf: bytes) -> int:
    """The page count from the PDF's page tree (xdvipdfmx often keeps it inside a compressed object stream)."""
    counts = [int(a or b) for a, b in _PAGES.findall(pdf)]
    for m in re.finditer(rb"/Type\s*/ObjStm\b", pdf):
        start = pdf.find(b"stream", m.end())
        if start < 0:
            continue
        start += 6 + (2 if pdf[start + 6:start + 8] == b"\r\n" else 1)
        try:
            data = zlib.decompressobj().decompress(pdf[start:start + 4_000_000], 4_000_000)
        except zlib.error:
            continue
        counts += [int(a or b) for a, b in _PAGES.findall(data)]
    return max(counts, default=0)


def compile_pdf(files: dict[str, str], main: str) -> dict:
    """Compile in an empty folder. Returns the response body."""
    started = time.monotonic()
    folder = tempfile.mkdtemp(prefix="forge-tex-")
    try:
        for name, text in files.items():
            with open(os.path.join(folder, name), "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
        env = {"PATH": os.environ.get("PATH", ""), "HOME": folder, "TMPDIR": folder, "TEMP": folder, "TMP": folder,
               "TECTONIC_CACHE_DIR": CACHE, "LANG": "C.UTF-8"}
        if os.name == "nt":   # Windows (testing on a PC) needs these to start programs and reach the network
            env.update({k: os.environ[k] for k in ("SYSTEMROOT", "WINDIR", "LOCALAPPDATA") if k in os.environ})
        try:
            run = subprocess.run([ENGINE, "--untrusted", "--keep-logs", "-c", "minimal", main], cwd=folder, env=env,
                                 capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=TIMEOUT_S)
            output, code = (run.stdout or "") + "\n" + (run.stderr or ""), run.returncode
        except subprocess.TimeoutExpired:
            return {"ok": False, "message": f"LaTeX took longer than {TIMEOUT_S} seconds and was stopped.", "problems": [],
                    "seconds": round(time.monotonic() - started, 1)}
        stem = main[:-4]
        log = ""
        if os.path.exists(os.path.join(folder, stem + ".log")):
            with open(os.path.join(folder, stem + ".log"), encoding="utf-8", errors="replace") as f:
                log = f.read()
        problems = problems_from(output, log)
        pdf_path = os.path.join(folder, stem + ".pdf")
        seconds = round(time.monotonic() - started, 1)
        if code != 0 or not os.path.exists(pdf_path):
            first = next((p["message"] for p in problems if p["level"] == "error"), "LaTeX stopped with an error.")
            return {"ok": False, "message": first, "problems": problems, "seconds": seconds}
        if os.path.getsize(pdf_path) > MAX_PDF:
            return {"ok": False, "message": "The PDF came out larger than 15 MB.", "problems": problems, "seconds": seconds}
        with open(pdf_path, "rb") as f:
            pdf = f.read()
        written = re.search(r"Output written on \S+ \((\d+) pages?", log)
        pages = pdf_pages(pdf) or (int(written.group(1)) if written else 0)
        return {"ok": True, "pdf": base64.b64encode(pdf).decode(), "pages": pages, "seconds": seconds, "problems": problems}
    finally:
        shutil.rmtree(folder, ignore_errors=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "forge-tex"

    def _send(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802 (the http.server name)
        if self.path.split("?")[0] in ("/health", "/"):
            self._send(200, {"status": "ok", "engine": VERSION})
        else:
            self._send(404, {"detail": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        global _waiting
        if self.path.split("?")[0] != "/compile":
            return self._send(404, {"detail": "Not found"})
        if not token_ok(self.headers.get("Authorization", "")):
            return self._send(401, {"detail": "Not allowed."})
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > MAX_BODY:
            return self._send(413, {"detail": "The LaTeX project is too large."})
        try:
            body = json.loads(self.rfile.read(size))
        except (ValueError, UnicodeDecodeError):
            return self._send(400, {"detail": "Send JSON."})
        files, main = body.get("files"), body.get("main", "paper.tex")
        why = check_files(files, main)
        if why:
            return self._send(422, {"ok": False, "message": why, "problems": [], "seconds": 0})
        with _lock:
            if _waiting >= WAITING_MAX:
                return self._send(503, {"detail": "Busy making other PDFs. Try again in a minute."})
            _waiting += 1
        try:
            with _run:
                result = compile_pdf(files, main)
        finally:
            with _lock:
                _waiting -= 1
        self._send(200, result)

    def log_message(self, fmt: str, *args) -> None:   # one short line per request, never the body
        sys.stderr.write("%s %s\n" % (self.command, fmt % args))


VERSION = "Tectonic"

if __name__ == "__main__":
    _seal_token()
    VERSION = engine_version()
    port = int(os.environ.get("PORT", "8100"))
    print(f"forge-tex on port {port} with {VERSION}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
