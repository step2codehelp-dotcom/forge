"""forge-tex (tex/server.py): what it refuses, what it tells the author, and who may use it.
The compile itself needs Tectonic, so it is checked when deploying, not here."""
import glob
import hashlib
import importlib.util
import os
import zlib

import pytest

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")


@pytest.fixture(scope="module")
def tex():
    spec = importlib.util.spec_from_file_location("forge_tex_server", os.path.join(ROOT, "tex", "server.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_every_venue_paper_accepted(tex):
    papers = glob.glob(os.path.join(ROOT, "tex", "warmup", "*", "paper.tex"))
    # 13 venues, the plain article in APA and Harvard style, and the A0 poster (no references file).
    assert len(papers) == 16
    for p in papers:
        folder = os.path.dirname(p)
        files = {n: open(os.path.join(folder, n), encoding="utf-8").read() for n in os.listdir(folder)}
        assert set(files) >= ({"paper.tex"} if os.path.basename(folder) == "poster" else {"paper.tex", "refs.bib"}), p
        assert tex.check_files(files, "paper.tex") == "", p
    assert os.path.exists(os.path.join(ROOT, "tex", "warmup", "springer-nature", "sn-jnl.cls"))


@pytest.mark.parametrize("text", [
    r"\input{/etc/passwd}", r"\input /proc/self/environ", r"\include{../../server}", r"\includegraphics[width=1cm]{C:/secret.png}",
    r"\lstinputlisting{~/.ssh/id_rsa}", r"\openin5=paper.tex", r"\immediate\write18{ls}", r"\directlua{os.execute('ls')}", r"\usepackage{\\host\share}",
])
def test_reading_outside_files_refused(tex, text):
    assert "outside" in tex.check_files({"paper.tex": text}, "paper.tex")


@pytest.mark.parametrize("files, main", [
    ({}, "paper.tex"), ({"paper.tex": "x"}, "other.tex"), ({"../paper.tex": "x"}, "../paper.tex"), ({"paper.tex": "x", "run.sh": "x"}, "paper.tex"),
    ({f"f{i}.tex": "x" for i in range(13)}, "f0.tex"), ({"paper.tex": 5}, "paper.tex"),
])
def test_odd_projects_refused(tex, files, main):
    assert tex.check_files(files, main)


def test_prose_paths_allowed(tex):
    assert tex.check_files({"paper.tex": "We keep the data in /data/train and/or ~/runs.", "sn-jnl.cls": "x"}, "paper.tex") == ""


def test_token(tex, monkeypatch):
    monkeypatch.setenv("TEX_TOKEN_SHA256", hashlib.sha256(b"s3cret").hexdigest())
    assert tex.token_ok("Bearer s3cret")
    assert not tex.token_ok("Bearer wrong") and not tex.token_ok("s3cret") and not tex.token_ok("")
    monkeypatch.delenv("TEX_TOKEN_SHA256")
    assert not tex.token_ok("Bearer s3cret")   # no token set: nobody may compile


def test_problems_for_the_author(tex):
    log = "\n".join([
        "! Undefined control sequence.", "l.42 \\foo", "",
        "LaTeX Warning: Citation `smith2020' on page 1 undefined on input line 17.",
        "LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.",
        "Overfull \\hbox (3.1pt too wide) in paragraph at lines 5--6", "Overfull \\hbox (1.0pt too wide) in paragraph at lines 9--9",
    ])
    out = tex.problems_from("Fontconfig error: Cannot load default config file\nerror: the XeTeX engine had an unrecoverable error", log)
    assert out[0] == {"level": "error", "message": "Undefined control sequence.", "line": 42}
    assert {"level": "warning", "message": "Citation `smith2020' on page 1 undefined", "line": 17} in out
    assert any(p["message"].startswith("2 lines stick out") for p in out)
    assert not any("Rerun" in p["message"] or "Fontconfig" in p["message"] for p in out)
    assert any(p["message"] == "the XeTeX engine had an unrecoverable error" for p in out)


def test_page_count_from_the_pdf(tex):
    inner = zlib.compress(b"1 0 2 40 << /Type /Catalog /Pages 2 0 R >> << /Type /Pages /Kids [3 0 R] /Count 7 >>")
    pdf = b"%PDF-1.5\n5 0 obj\n<< /Type /ObjStm /N 2 /First 8 /Filter /FlateDecode /Length " + str(len(inner)).encode() + b" >>\nstream\n" + inner + b"\nendstream\nendobj\n"
    assert tex.pdf_pages(pdf) == 7
    assert tex.pdf_pages(b"%PDF-1.4\n1 0 obj << /Count 3 /Type /Pages /Kids [] >> endobj") == 3
    assert tex.pdf_pages(b"not a pdf") == 0
