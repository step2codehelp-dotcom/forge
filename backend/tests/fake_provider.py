"""A fake AI provider for tests and local checks: speaks the OpenAI chat API and Ollama's /api/chat.

Put a trigger in the last user message to force a failure:
  [fake:429]        429 rate limit with Retry-After: 7
  [fake:quota]      429 insufficient_quota (daily quota used up)
  [fake:401]        bad key
  [fake:404]        unknown model
  [fake:500]        provider error
  [fake:context]    400 context length exceeded
  [fake:cut]        streams a little, then the connection drops
  [fake:slow]       thinks for a second before the first word
Code mode's "select code and ask" ([fake:sel]): a question about the selected excerpt is answered
by naming it; any other request adds a comment above its first line with an EDIT block.
A model name containing "busy" always gets the 429, and one containing "spent" the quota error.
An API key containing "busykey" gets the 429, and one containing "badkey" the bad-key error.
One containing "silent" answers with nothing: it spent its tokens thinking.

Run it on its own:  python tests/fake_provider.py 11500
"""
import json
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ANSWER = ("Hello from the fake provider. This answer is streamed in small pieces so Forge can be tested "
          "without a real model or any API key.")
# Forge's Code mode, end to end: a plan, a step that writes a page, and changes that claim more than they do.
PLAN_ANSWER = "I will build a small page.\nTEMPLATE: static\nNAME: Fake Page\n- [ ] Write the page\n"


def design_answer(prompt: str) -> str:
    """The designer's answer: like a model that follows the design research when the prompt has it."""
    fonts = re.search(r"Fonts that fit: (.+?) for headings, (.+?) for text", prompt)
    accent = re.search(r"Suggested accent: (#[0-9a-f]{6})", prompt)
    kind = re.search(r"The closest kind of app: (.+?)\.", prompt)
    out = ["THEME: forest", "HEADING FONT: " + (fonts.group(1) if fonts else "Sora"), "BODY FONT: " + (fonts.group(2) if fonts else "Inter"), "CORNERS: soft"]
    if accent:
        out.append("ACCENT: " + accent.group(1))
    out += ["MOOD: " + ("researched as " + kind.group(1) if kind else "plain"), "BRAND: Fake, icon star", "LAYOUT:", "- .app-shell with a .sidebar", "DETAILS:", "- An empty state"]
    return "\n".join(out) + "\n"
PAGE_FILES = ('<<<FILE path="frontend/index.html">>>\n<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Fake Page</title>'
              '<link rel="stylesheet" href="style.css"></head>\n<body><main><h1>Fake page</h1><p>Made by the fake provider.</p></main>'
              '<script src="app.js"></script></body></html>\n<<<END FILE>>>\n<<<FILE path="frontend/style.css">>>\n'
              'body { font-family: sans-serif; margin: 40px; }\n<<<END FILE>>>\n<<<FILE path="frontend/app.js">>>\n'
              "console.log('ready');\n<<<END FILE>>>\nWrote the page.\n")


def todo_files(delete_works: bool) -> str:
    """A small todo app for "[fake:todo]" builds. Its Delete button does nothing until the tester's fix."""
    remove = "items = items.filter(function (x) { return x.id !== it.id; }); save(); draw();" if delete_works else "/* not done yet */"
    app = ("var items = JSON.parse(localStorage.getItem('todos') || 'null') || [{ id: 1, text: 'Buy milk' }, { id: 2, text: 'Walk the dog' }];\n"
           "function save() { localStorage.setItem('todos', JSON.stringify(items)); }\n"
           "function draw() {\n  var ul = document.getElementById('list'); ul.innerHTML = '';\n"
           "  items.forEach(function (it) {\n    var li = document.createElement('li'), s = document.createElement('span'), b = document.createElement('button');\n"
           "    s.textContent = it.text; b.textContent = 'Delete';\n    b.onclick = function () { " + remove + " };\n"
           "    li.appendChild(s); li.appendChild(b); ul.appendChild(li);\n  });\n"
           "  document.getElementById('count').textContent = items.length + ' tasks';\n}\n"
           "document.getElementById('add').addEventListener('submit', function (e) {\n  e.preventDefault();\n"
           "  var t = document.getElementById('task'), v = t.value.trim(); if (!v) return;\n"
           "  items.unshift({ id: Date.now(), text: v }); t.value = ''; save(); draw();\n});\ndraw();\n")
    page = ('<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Tasks</title><link rel="stylesheet" href="style.css"></head>\n'
            '<body><main><h1>Tasks</h1><form id="add"><label for="task">New task</label><input id="task" placeholder="What needs doing?">'
            '<button type="submit">Add task</button></form><p id="count"></p><ul id="list"></ul></main><script src="app.js"></script></body></html>\n')
    out = '<<<FILE path="frontend/app.js">>>\n' + app + '<<<END FILE>>>\n'
    if not delete_works:
        out = ('<<<FILE path="frontend/index.html">>>\n' + page + '<<<END FILE>>>\n<<<FILE path="frontend/style.css">>>\n'
               'body { font-family: sans-serif; margin: 40px; }\nli { display: flex; gap: 8px; }\n<<<END FILE>>>\n' + out + 'Wrote the task list.\n')
    else:
        out += "The Delete button now removes the task.\n"
    return out


def selection_answer(prompt: str) -> str:
    """Answers about the code the user selected, so a live check can see what reached the model."""
    m = re.search(r"Excerpt of (\S+), (lines? [\d-]+)[^\n]*:\n(`{3,})\w*\n(.*?)\n\3", prompt, re.S)
    if not m:
        return "I can't see any selected code."
    path, where, code = m.group(1), m.group(2), m.group(4)
    task = prompt.rsplit("# Your task now", 1)[-1]
    first = code.split("\n")[0]
    if "?" in task:
        return f"You selected {path}, {where}. It starts with `{first.strip()}` and has {len(code.splitlines())} lines."
    note = "<!-- Changed by Forge -->" if path.endswith(".html") else "/* Changed by Forge */" if path.endswith(".css") else "// Changed by Forge"
    indent = first[: len(first) - len(first.lstrip())]
    return (f"Added a note above the selected code in {path}.\n\n<<<EDIT path=\"{path}\">>>\n<<<SEARCH>>>\n{first}\n"
            f"<<<REPLACE>>>\n{indent}{note}\n{first}\n<<<END EDIT>>>\n")


def tester_answer(prompt: str) -> str:
    """The tester's answer: checks written from the page outline, like a model would."""
    fields = re.search(r"^Fields: (.+)$", prompt, re.M)
    buttons = re.search(r"^Buttons and links: (.+)$", prompt, re.M)
    names = re.findall(r'"([^"]+)" \((?:text|textarea)\)', fields.group(1)) if fields else []
    clicks = re.findall(r'"([^"]+)"', buttons.group(1)) if buttons else []
    add = next((b for b in clicks if re.match(r"(add|save|create)", b, re.I)), clicks[0] if clicks else "Add")
    out = ["TEST: Add a task", f'- type "{names[0] if names else "Task"}" = Forge check 42', f'- click "{add}"', '- see "Forge check 42"']
    if "Delete" in clicks:
        out += ["TEST: Delete it", '- click "Delete" next to "Forge check 42"', '- not see "Forge check 42"']
    return "\n".join(out) + "\n"


CLAIM_ANSWER = "I've added a footer to index.html and styled it in style.css. The footer now shows the year."
HALF_ANSWER = ('I will add a footer to index.html and style it in style.css.\n<<<FILE path="frontend/index.html">>>\n<!DOCTYPE html>\n'
               '<html lang="en"><head><meta charset="utf-8"><title>Fake Page</title><link rel="stylesheet" href="style.css"></head>\n'
               '<body><main><h1>Fake page</h1><p>Made by the fake provider.</p></main><footer>2026</footer>'
               '<script src="app.js"></script></body></html>\n<<<END FILE>>>\nThe page now has a footer.\n')
STYLE_ANSWER = ('<<<FILE path="frontend/style.css">>>\nbody { font-family: sans-serif; margin: 40px; }\n'
                'footer { margin-top: 24px; color: #777; }\n<<<END FILE>>>\nStyled the footer.\n')
CODE_ANSWER = ("Here is a tiny app.\n\n```html\n<!DOCTYPE html>\n<html><head><title>Fake app</title></head>"
               "<body><h1>Fake provider app</h1><p>Made by the fake provider.</p></body></html>\n```\n")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    requests: list[dict] = []      # what the provider received (headers + body), for tests to inspect

    def log_message(self, *args):  # quiet
        pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _json(self, status, obj, headers=None):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.rstrip("/") in ("/api/tags",):
            return self._json(200, {"models": [{"name": "fake-coder:latest"}]})
        if self.path.rstrip("/").endswith("/models"):
            Handler.requests.append({"path": self.path, "auth": self.headers.get("Authorization"), "body": None})
            return self._json(200, {"object": "list", "data": [{"id": "fake-coder", "object": "model"}]})
        self._json(404, {"error": {"message": "not found"}})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        Handler.requests.append({"path": self.path, "auth": self.headers.get("Authorization"), "body": body})
        msgs = body.get("messages") or []
        prompt = next((m.get("content") for m in reversed(msgs) if m.get("role") == "user"), "") or ""
        if isinstance(prompt, list):   # content parts
            prompt = " ".join(p.get("text", "") for p in prompt if isinstance(p, dict))

        model = str(body.get("model") or "")
        auth = self.headers.get("Authorization") or ""
        if "busykey" in auth:
            prompt += " [fake:429]"
        elif "badkey" in auth:
            prompt += " [fake:401]"
        if "busy" in model:
            prompt += " [fake:429]"
        elif "spent" in model:
            prompt += " [fake:quota]"
        if "[fake:429]" in prompt:
            return self._json(429, {"error": {"message": "Rate limit reached for requests. Please try again in 7s.",
                                              "type": "rate_limit_error", "code": "rate_limit_exceeded"}},
                              {"Retry-After": "7"})
        if "[fake:quota]" in prompt:
            return self._json(429, {"error": {"message": "You exceeded your current quota: free-models-per-day.",
                                              "type": "insufficient_quota", "code": "insufficient_quota"}})
        if "[fake:401]" in prompt:
            return self._json(401, {"error": {"message": "Incorrect API key provided.", "type": "invalid_request_error",
                                              "code": "invalid_api_key"}})
        if "[fake:404]" in prompt:
            return self._json(404, {"error": {"message": f"The model `{body.get('model')}` does not exist.",
                                              "type": "invalid_request_error", "code": "model_not_found"}})
        if "[fake:500]" in prompt:
            return self._json(500, {"error": {"message": "Internal server error", "type": "server_error"}})
        if "[fake:context]" in prompt:
            return self._json(400, {"error": {"message": "This model's maximum context length is 8192 tokens.",
                                              "type": "invalid_request_error", "code": "context_length_exceeded"}})

        system = next((m.get("content") for m in msgs if m.get("role") == "system"), "") or ""
        if "You are the designer" in str(system):
            text = design_answer(prompt)
        elif "You are the tester" in str(system):
            text = tester_answer(prompt)
        elif "[fake:sel]" in prompt:
            text = selection_answer(prompt)
        elif "[fake:todo]" in prompt and "Forge tried the app in the preview" in prompt:
            text = todo_files(True)
        elif "[fake:todo]" in prompt and "Do step " in prompt:
            text = todo_files(False)
        elif "[fake:todo-break]" in prompt:   # a change that breaks Delete again, for the tester to catch
            app_js = todo_files(False).split('<<<FILE path="frontend/app.js">>>')[1]
            text = '<<<FILE path="frontend/app.js">>>' + app_js.replace("Wrote the task list.", "Tidied the list code.")
        elif "TEMPLATE: <template id>" in str(system):
            text = PLAN_ANSWER
        elif "says this file changes" in prompt:
            text = STYLE_ANSWER
        elif "[fake:claim]" in prompt:
            text = CLAIM_ANSWER
        elif "[fake:half]" in prompt:
            text = HALF_ANSWER
        elif "Do step " in prompt:
            text = PAGE_FILES
        else:
            text = CODE_ANSWER if "app" in prompt.lower() or "build" in prompt.lower() else ANSWER
        pieces = [text[i:i + 12] for i in range(0, len(text), 12)] if "silent" not in model else []
        if self.path.startswith("/api/chat"):
            return self._ollama(body, pieces, "[fake:cut]" in prompt)
        if not body.get("stream"):
            return self._json(200, {"id": "fake-1", "object": "chat.completion", "model": body.get("model"),
                                    "choices": [{"index": 0, "finish_reason": "stop",
                                                 "message": {"role": "assistant", "content": text}}],
                                    "usage": {"prompt_tokens": 11, "completion_tokens": 22, "total_tokens": 33}})
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()

        def chunk(obj):
            self.wfile.write(b"data: " + json.dumps(obj).encode() + b"\n\n")
            self.wfile.flush()

        base = {"id": "fake-1", "object": "chat.completion.chunk", "created": int(time.time()), "model": body.get("model")}
        if "[fake:slow]" in prompt:
            time.sleep(1.0)
        for n, p in enumerate(pieces):
            if "[fake:cut]" in prompt and n == 3:
                self.close_connection = True
                self.connection.shutdown(2)   # drop the connection mid-answer
                return
            chunk({**base, "choices": [{"index": 0, "delta": {"content": p}, "finish_reason": None}]})
            time.sleep(0.005)
        chunk({**base, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
        if (body.get("stream_options") or {}).get("include_usage"):
            chunk({**base, "choices": [], "usage": {"prompt_tokens": 11, "completion_tokens": len(pieces), "total_tokens": 11 + len(pieces)}})
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()
        self.close_connection = True

    def _ollama(self, body, pieces, cut):
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Connection", "close")
        self.end_headers()
        for n, p in enumerate(pieces):
            if cut and n == 3:
                self.connection.shutdown(2)
                return
            self.wfile.write(json.dumps({"model": body.get("model"), "message": {"role": "assistant", "content": p},
                                         "done": False}).encode() + b"\n")
            self.wfile.flush()
            time.sleep(0.005)
        self.wfile.write(json.dumps({"model": body.get("model"), "done": True, "done_reason": "stop",
                                     "prompt_eval_count": 11, "eval_count": len(pieces)}).encode() + b"\n")
        self.wfile.flush()
        self.close_connection = True


def start(port: int = 0) -> tuple[ThreadingHTTPServer, str]:
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


if __name__ == "__main__":
    srv, url = start(int(sys.argv[1]) if len(sys.argv) > 1 else 11500)
    print(f"fake provider on {url}  (OpenAI API at {url}/v1, Ollama API at {url}/api/chat)", flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        srv.shutdown()
