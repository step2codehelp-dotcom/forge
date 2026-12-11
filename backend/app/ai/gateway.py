"""Streaming from any provider through LiteLLM (the only code path to providers), plus the mock model."""
import asyncio
import html
import re
import logging
import os
import threading
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

from ..config import get_settings
from .errors import GatewayError, normalize

log = logging.getLogger("forge.ai")

# Never fetch LiteLLM's price list from the internet at import time, and keep its logs quiet
# (provider errors can contain request details).
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
os.environ.setdefault("LITELLM_LOG", "ERROR")

_litellm = None
_load_lock = threading.Lock()


def _load():
    global _litellm
    with _load_lock:
        if _litellm is None:
            import litellm  # several seconds of CPU and ~200 MB: done once, in the background
            litellm.telemetry = False
            litellm.suppress_debug_info = True
            litellm.drop_params = True          # skip settings a provider doesn't support
            logging.getLogger("LiteLLM").setLevel(logging.ERROR)
            _litellm = litellm
    return _litellm


def _warm_up() -> None:
    """Import LiteLLM, then run one offline request (mock_response) so the first real answer starts quickly."""
    litellm = _load()
    try:
        async def once():
            resp = await litellm.acompletion(model="openai/warm-up", messages=[{"role": "user", "content": "hi"}],
                                             mock_response="ok", stream=True, api_key="none")
            async for _ in resp:
                pass
        asyncio.run(once())
    except Exception:  # noqa: BLE001 - warming up is optional
        log.debug("LiteLLM warm-up failed", exc_info=True)


def preload_in_background() -> None:
    threading.Thread(target=_warm_up, name="litellm-preload", daemon=True).start()


def is_loaded() -> bool:
    return _litellm is not None


async def get_litellm():
    return _litellm if _litellm is not None else await asyncio.to_thread(_load)


@dataclass
class Target:
    model: str                       # full LiteLLM model name, e.g. "groq/llama-3.3-70b-versatile"
    provider: str                    # for usage records and messages
    label: str                       # shown to the user
    kwargs: dict = field(default_factory=dict, repr=False)   # api_key, api_base ... (never logged)
    max_tokens: int | None = None

    def secrets(self) -> list[str]:
        return [v for k, v in self.kwargs.items() if isinstance(v, str) and ("key" in k or "secret" in k)]


STOP = {"stop": "end", "end_turn": "end", "length": "length", "max_tokens": "length",
        "content_filter": "refusal", "refusal": "refusal", "safety": "refusal"}


async def stream_target(t: Target, messages: list[dict]) -> AsyncIterator[tuple[str, object]]:
    """Yields ("delta", text) chunks, then ("done", {"stop_reason", "usage"}). Raises GatewayError."""
    litellm = await get_litellm()
    s = get_settings()
    params = dict(model=t.model, messages=messages, stream=True, timeout=s.ai_timeout_s, num_retries=0,
                  stream_options={"include_usage": True}, **t.kwargs)
    if t.max_tokens:
        params["max_tokens"] = t.max_tokens
    try:
        resp = await litellm.acompletion(**params)
    except Exception as e:  # noqa: BLE001 - every provider error becomes a Forge error code
        raise normalize(e, t.provider, t.secrets()) from None
    stop, usage, out_chars = None, None, 0
    try:
        async for chunk in resp:
            choices = getattr(chunk, "choices", None) or []
            if choices:
                ch = choices[0]
                delta = getattr(ch, "delta", None)
                text = getattr(delta, "content", None) if delta is not None else None
                if text:
                    out_chars += len(text)
                    yield "delta", text
                if getattr(ch, "finish_reason", None):
                    stop = ch.finish_reason
            u = getattr(chunk, "usage", None)
            if u and getattr(u, "completion_tokens", None) is not None:
                usage = u
    except GatewayError:
        raise
    except Exception as e:  # noqa: BLE001
        raise normalize(e, t.provider, t.secrets()) from None
    finally:
        closer = getattr(resp, "aclose", None) or getattr(getattr(resp, "completion_stream", None), "aclose", None)
        if closer:
            try:
                await closer()
            except Exception:  # noqa: BLE001 - closing is best effort
                pass
    tin = getattr(usage, "prompt_tokens", None) if usage else None
    tout = getattr(usage, "completion_tokens", None) if usage else None
    yield "done", {"stop_reason": STOP.get(str(stop), "end"),
                   "usage": {"in": int(tin) if tin is not None else sum(len(m["content"]) for m in messages) // 4,
                             "out": int(tout) if tout is not None else out_chars // 4}}


# ---------------------------------------------------------------- mock model (MOCK_AI=1)
FILLER = ("This is a mock answer from Forge Cloud test mode. It streams like a real model so the app, "
          "the database and load tests can be checked without spending any AI quota. ").split()


MOCK_STATIC_CSS = """body { font-family: system-ui, sans-serif; margin: 0; background: #f7f5f2; color: #1f1d1a; }
main { max-width: 480px; margin: 64px auto; padding: 0 20px; text-align: center; }
.count { font-size: 64px; font-weight: 700; margin: 24px 0; }
button { padding: 10px 18px; border: 0; border-radius: 8px; background: #e85d2c; color: #fff; font-size: 16px; cursor: pointer; }
"""


def _mock_title(prompt: str) -> str:
    clean = re.sub(r"\[mock:[a-z]+(?:@\d+)?\]", "", prompt)
    return " ".join(clean.split()[:8]) or "Mock app"


def _mock_goal(prompt: str) -> str:
    m = re.search(r"# Goal\n(.+)", prompt)
    return _mock_title(m.group(1) if m else prompt)


def _jsx_safe(text: str) -> str:
    return html.escape(re.sub(r"[{}<>`$\\]", "", text))


def _mock_agent(system: str, prompt: str) -> str | None:
    """Answers for Forge's Code mode agent prompts (plan, step, fix, edit). None for anything else."""
    if "you make a short plan that the user approves" in system:
        title = _mock_title(prompt)
        static = re.search(r"\b(static|landing|counter|single page|calculator)\b", prompt, re.I)
        if static:
            return (f"I'll build {title} as a single page with plain HTML, CSS and JavaScript.\n\n"
                    "TEMPLATE: static\n\n"
                    "- [ ] 1. Create the page with index.html, style.css and app.js\n"
                    "- [ ] 2. Add a reset button\n"
                    "- [ ] 3. Write the README\n")
        return (f"I'll build {title} on the React, Express and SQLite starter, with the list saved in the database.\n\n"
                "TEMPLATE: react-express-sqlite\n\n"
                "- [ ] 1. Show the app name and how many items are left\n"
                "- [ ] 2. Add a stats endpoint to the API\n"
                "- [ ] 3. Update README.md with the app name\n")
    goal = _mock_goal(prompt)
    if "Fix the problems described below" in system:
        if "showWelcome" in prompt:
            return ("<<<EDIT path=\"frontend/app.js\">>>\n<<<SEARCH>>>\nshowWelcome();\n<<<REPLACE>>>\n"
                    "console.log('Welcome');\n<<<END EDIT>>>\n\nRemoved the call to a function that does not exist.")
        return "Nothing to fix that I can see."
    if "You are doing ONE step of a plan" in system:
        m = re.search(r"Do step (\d+) of \d+", prompt)
        n = int(m.group(1)) if m else 1
        static = "frontend/src/App.jsx" not in prompt
        if static and n == 1:
            js = ("let count = 0;\nconst out = document.getElementById('count');\n"
                  "document.getElementById('add').addEventListener('click', () => {\n  count += 1;\n  out.textContent = count;\n});\n")
            if "[mock:bug]" in prompt:
                js = "showWelcome();\n" + js
            return ("<<<FILE path=\"frontend/index.html\">>>\n<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
                    f"<title>{html.escape(goal)}</title>\n<link rel=\"stylesheet\" href=\"style.css\">\n</head>\n<body>\n<main>\n"
                    f"<h1>{html.escape(goal)}</h1>\n<div class=\"count\" id=\"count\">0</div>\n<button id=\"add\">Add one</button>\n"
                    "</main>\n<script src=\"app.js\"></script>\n</body>\n</html>\n<<<END FILE>>>\n\n"
                    f"<<<FILE path=\"frontend/style.css\">>>\n{MOCK_STATIC_CSS}<<<END FILE>>>\n\n"
                    f"<<<FILE path=\"frontend/app.js\">>>\n{js}<<<END FILE>>>\n\n"
                    "Created the page, its styles and the counter code.")
        if static and n == 2:
            return ("<<<EDIT path=\"frontend/index.html\">>>\n<<<SEARCH>>>\n<button id=\"add\">Add one</button>\n<<<REPLACE>>>\n"
                    "<button id=\"add\">Add one</button>\n<button id=\"reset\">Reset</button>\n<<<END EDIT>>>\n\n"
                    "<<<EDIT path=\"frontend/app.js\">>>\n<<<SEARCH>>>\n  out.textContent = count;\n});\n<<<REPLACE>>>\n"
                    "  out.textContent = count;\n});\ndocument.getElementById('reset').addEventListener('click', () => {\n"
                    "  count = 0;\n  out.textContent = count;\n});\n<<<END EDIT>>>\n\nAdded a reset button.")
        if static and n == 3:
            return (f"<<<FILE path=\"README.md\">>>\n# {goal}\n\nMade with Forge.\n\n## Run it\n\n"
                    "Open `frontend/index.html` in your browser. Nothing to install.\n<<<END FILE>>>\n\nWrote the README.")
        if n == 1:
            return ("<<<EDIT path=\"frontend/src/App.jsx\">>>\n<<<SEARCH>>>\n      <h1>My list</h1>\n<<<REPLACE>>>\n"
                    f"      <h1>{_jsx_safe(goal)}</h1>\n"
                    "      <p className=\"muted\">{items.filter(i => !i.done).length} left to do</p>\n<<<END EDIT>>>\n\n"
                    "The heading now shows the app name and how many items are left.")
        if n == 2:
            return ("<<<EDIT path=\"backend/app.js\">>>\n<<<SEARCH>>>\n  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));\n"
                    "<<<REPLACE>>>\n  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));\n\n"
                    "  app.get('/api/stats', (req, res) => {\n"
                    "    const row = db.prepare('SELECT COUNT(*) AS total, SUM(done) AS done FROM items').get();\n"
                    "    res.json({ total: row.total, done: row.done || 0 });\n  });\n<<<END EDIT>>>\n\n"
                    "Added GET /api/stats with the number of items and how many are done.")
        if n == 3:
            return (f"<<<EDIT path=\"README.md\">>>\n<<<SEARCH>>>\n# My App\n<<<REPLACE>>>\n# {goal}\n<<<END EDIT>>>\n\n"
                    "Put the app name in the README.")
        return "Nothing to change for this step."
    if "The user asks for a change to the current project" in system:
        target = ("frontend/src/App.css" if "frontend/src/App.css" in prompt
                  else "frontend/style.css")
        return (f"I'll change the button colour in {target}.\n\n<<<EDIT path=\"{target}\">>>\n<<<SEARCH>>>\n"
                "background: #e85d2c;\n<<<REPLACE>>>\nbackground: #2f7d5b;\n<<<END EDIT>>>\n\nThe buttons are green now.")
    if "You are Forge, a coding agent" in system:
        return "Nothing else to change."
    return None


def mock_answer(prompt: str, purpose: str | None, n_tokens: int, system: str = "") -> str:
    agent = _mock_agent(system, prompt)
    if agent is not None:
        return agent
    title = _mock_title(prompt)
    if purpose == "code":
        safe = html.escape(title)
        return (
            f"Here is a small mock app for: {title}\n\n"
            "```html\n<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
            f"<title>{safe}</title>\n<style>body{{font-family:system-ui;margin:40px;color:#18181b}}"
            "button{padding:8px 14px;border-radius:8px;border:0;background:#5b5bd6;color:#fff}</style>\n"
            f"</head>\n<body>\n<h1>{safe}</h1>\n<p>Mock app made in Forge Cloud test mode.</p>\n"
            "<button onclick=\"this.textContent='Clicked ' + (++window.n || (window.n = 1)) + ' times'\">Click me</button>\n"
            "</body>\n</html>\n```\n\n- Built by the mock model\n- Pick a real model for real code\n"
        )
    words = []
    while len(words) < n_tokens:
        words.extend(FILLER)
    return f"# Mock answer\n\n**Your request:** {title}\n\n" + " ".join(words[:n_tokens]) + "\n"


async def mock_stream(messages: list[dict], purpose: str | None) -> AsyncIterator[tuple[str, object]]:
    """The mock model. Put [mock:quota], [mock:rate] or [mock:error] in the message to force an error."""
    s = get_settings()
    prompt = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
    system = next((m["content"] for m in messages if m["role"] == "system"), "")
    words = mock_answer(prompt, purpose, s.mock_ai_tokens, system).split(" ")
    # [mock:quota] fails any request; [mock:quota@2] only step 2 of an agent run, and not once it is resumed.
    forced = None
    for kind, step in re.findall(r"\[mock:(quota|rate|error)(?:@(\d+))?\]", prompt):
        if not step or (f"Do step {step} of" in prompt and "Resumed after a pause" not in prompt):
            forced = kind
            break
    fail_at = len(words) // 3 if forced else None
    sent = 0
    for i in range(0, len(words), 3):
        if fail_at is not None and i >= fail_at:
            from datetime import datetime, timedelta, timezone
            if forced == "quota":
                raise GatewayError("quota_exceeded", "Mock quota reached.", datetime.now(timezone.utc) + timedelta(hours=3), "mock")
            if forced == "rate":
                raise GatewayError("rate_limited", "Mock rate limit (429).", datetime.now(timezone.utc) + timedelta(seconds=30), "mock")
            raise GatewayError("provider_down", "Mock provider error.", None, "mock")
        chunk = " ".join(words[i:i + 3]) + (" " if i + 3 < len(words) else "")
        sent += len(chunk)
        yield "delta", chunk
        await asyncio.sleep(s.mock_ai_delay_ms / 1000)
    yield "done", {"stop_reason": "end",
                   "usage": {"in": sum(len(m["content"]) for m in messages) // 4, "out": sent // 4}}
