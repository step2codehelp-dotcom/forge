"""Streaming from any provider through LiteLLM (the only code path to providers), plus the mock model."""
import asyncio
import html
import json
import re
import logging
import os
import threading
from collections.abc import AsyncIterator
from dataclasses import dataclass, field, replace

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
    # Forge Cloud: one model with one of its keys. Requests are counted and failures rest per deployment.
    deploy: str = ""                 # registry.Deployment.key ("" = the model name)
    group: str = ""                  # the model's id: its keys share it
    rpm: int | None = None           # the key's limits, if the admin set them
    rpd: int | None = None

    @property
    def slot(self) -> str:
        return self.deploy or self.model

    @property
    def family(self) -> str:
        return self.group or self.model

    def secrets(self) -> list[str]:
        return [v for k, v in self.kwargs.items() if isinstance(v, str) and ("key" in k or "secret" in k)]


# Gemini 2.5 and 3 think before they answer, and the thinking counts against the answer's token limit. At the default
# level a long file can use all of it: the model drafts the file while thinking, then the answer starts partway through
# the file and stops early. Code gets a low level, so the limit goes to the code itself.
GEMINI_THINKS = re.compile(r"^(?:gemini|vertex_ai)/gemini-(?:2\.5|[3-9])", re.I)


def for_purpose(t: Target, purpose: str | None) -> Target:
    if purpose == "code" and GEMINI_THINKS.match(t.model) and "reasoning_effort" not in t.kwargs:
        return replace(t, kwargs={**t.kwargs, "reasoning_effort": "low"})
    return t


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
    clean = re.sub(r"\[mock:[a-z]+(?:@\d+)?\]", "", prompt.split("\n\n# ")[0])   # the user's words, not Forge's build brief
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
            return ("<<<EDIT path=\"frontend/src/App.jsx\">>>\n<<<SEARCH>>>\n          My list\n        </a>\n<<<REPLACE>>>\n"
                    f"          {_jsx_safe(goal[:40])}\n        </a>\n<<<END EDIT>>>\n\n"
                    "The sidebar now shows the app name; the page already shows how many items are left.")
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


def _mock_results(text: str) -> list[str]:
    """The author's own result numbers in a text (decimals, percentages, 3+ digits; not years), as Paper mode counts them."""
    nums = re.findall(r"\d+\.\d+|\d+(?:\.\d+)?\s?%|\b\d{3,}\b", text)
    return [n.strip() for n in nums if not re.fullmatch(r"(19|20)\d\d", n.strip())]


def _mock_notes(prompt: str) -> str:
    m = re.search(r"# The author's notes[^\n]*\n(.*?)(?:\n# |\Z)", prompt, re.S)
    return m.group(1) if m else ""


def _mock_paper(system: str, prompt: str) -> str | None:
    """Answers for Paper mode's agents (outline, plotting, section writer, reviewer, editor). None for anything else.
    A survey when the notes have no results, an empirical paper when they do. One section claims a number that
    isn't in the notes, so the integrity gate has something to catch; the rewrite drops it, unless the notes say
    ALWAYS-UNSUPPORTED, which tests the gate's stop. EMPTY-SECTION makes the Introduction come back empty."""
    if "Forge Paper" not in system:
        return None
    if "outline agent" in system:
        m = re.search(r"# What the author wants\n(.+)", prompt)
        topic = _mock_title(m.group(1) if m else prompt).rstrip(".")
        generic = {"survey", "paper", "position", "short", "study", "review", "write", "with", "from", "about", "small", "neurips", "ieee", "format"}
        words = [w for w in re.findall(r"[A-Za-z]+", topic) if len(w) > 3 and w.lower() not in generic][:4] or ["research"]
        empirical = len(_mock_results(prompt)) >= 3
        names = ([("Introduction", "Motivate the problem and state the contributions"), ("Related Work", "Group the references by theme"),
                  ("Method", "Describe the approach"), ("Results", "Report the results from the notes"), ("Discussion", "What the results mean"),
                  ("Conclusion", "Sum up")] if empirical else
                 [("Introduction", "Motivate the topic and state the question"), ("Background", "Define the terms"),
                  ("Related Work", "Group the references by theme"), ("Main Approaches", "Compare the approaches"),
                  ("Open Problems", "What is still unsolved"), ("Conclusion", "Sum up")])
        return json.dumps({
            "title": f"{topic[:1].upper()}{topic[1:]}" + ("" if empirical else ": a survey of methods and open problems"),
            "kind": "empirical" if empirical else "survey", "question": f"What is known about {topic.lower()}, and what is still open?",
            "contributions": ["A map of the main approaches", "A comparison of their trade-offs", "A list of open problems"],
            "sections": [{"name": n, "goal": g, "points": []} for n, g in names],
            "queries": [" ".join(words), " ".join(words[:2]) + " methods", " ".join(words[:2]) + " evaluation"],
            "key_papers": [{"title": "Attention Is All You Need", "year": 2017}],
        })
    if "plotting agent" in system:
        notes = _mock_notes(prompt)
        found = re.search(r"Sections: (.+)", prompt)
        secs = [x.strip() for x in found.group(1).split(",")] if found else ["Results"]
        figs = []
        method = next((x for x in secs if x in ("Method", "Main Approaches", "Background")), None)
        if method:
            figs.append({"kind": "flow", "section": method, "caption": "Overview of the approach, from data to evaluation.",
                         "steps": ["Collect data", "Build the model", "Evaluate", "Compare"]})
        pairs = re.findall(r"([A-Z][\w-]{1,20})[^\d\n]{0,15}?(\d+\.\d+)", notes)
        if len(pairs) >= 2:
            figs.append({"kind": "bar", "section": "Results" if "Results" in secs else secs[-2], "caption": "The main measure for each setting in the notes.",
                         "x_label": "Setting", "y_label": "Score", "categories": [a for a, _ in pairs[:4]],
                         "series": [{"name": "Score", "values": [float(b) for _, b in pairs[:4]]}]})
        return json.dumps({"figures": figs})
    if "editor of Forge Paper" in system:
        names = re.findall(r"^\d+\. ([^:\n]+)", prompt, re.M)
        ask = prompt.split("# The author asks", 1)[-1].lower()
        return json.dumps({"sections": [n for n in names if n.lower() in ask][:3] or names[:1]})
    if "reviewer of Forge Paper" in system:
        r = re.search(r"Review round (\d+)", prompt)
        n = int(r.group(1)) if r else 1
        names = re.findall(r"^\d+\. ([^:\n]+)", prompt, re.M) or ["Introduction"]
        base = 58 + 9 * (n - 1)
        pick = [x for x in names if x in ("Related Work", "Main Approaches", "Introduction")] or names
        return json.dumps({
            "scores": {"depth": base, "execution": base + 2, "flow": base + 6, "clarity": base + 8, "evidence": base - 4, "style": base + 10},
            "summary": "A clear survey that needs more comparison between the approaches." if n == 1 else "Better comparisons; the open problems could be sharper.",
            "strengths": ["Clear structure", "Cites the main work"],
            "weaknesses": [{"section": pick[0], "problem": "The approaches are listed rather than compared.", "fix": "Compare them on cost, accuracy and data needs."},
                           {"section": pick[-1], "problem": "Some claims have no citation.", "fix": "Cite a reference for each claim."}][: 2 if n == 1 else 1],
        })
    keys = re.findall(r"^\[@([A-Za-z0-9_:-]+)\]", prompt, re.M)
    cite = lambda i: f" [@{keys[i % len(keys)]}]" if keys else ""
    if "Write the abstract" in prompt:
        nums = _mock_results(_mock_notes(prompt))
        text = ("This paper surveys the main approaches to the topic, groups them by the problem they solve, and compares their "
                "trade-offs in cost, accuracy and the data they need. " + (f"The method reaches an accuracy of {nums[0]} in the authors' experiments. " if nums else "") +
                "It closes with the open problems that matter most. Forge test model: this text is a placeholder that shows how Paper mode works.")
        text += "\n\nKeywords: test model; paper mode; placeholder text; forge"
        if "Highlights:" in prompt:
            text += "\nHighlights:\n- Compares the main approaches on cost and accuracy\n- Lists the open problems that matter most\n- Placeholder text from the Forge test model"
        return text
    m = re.search(r'(?:Write section \d+ of \d+: |Rewrite the section )"([^"]+)"', prompt)
    name = m.group(1) if m else "Section"
    revised = "Rewrite the section" in prompt
    if name == "Introduction" and not revised and "EMPTY-SECTION" in prompt:
        return "<think>Planning the introduction before writing it"   # reasoning cut off: no section text
    body = [f"## {name}", "",
            f"This section{' (revised)' if revised else ''} covers {name.lower()}. Earlier work set out the main ideas{cite(0)}, "
            f"and later studies refined them{cite(1)}.",
            "", f"Two lines of work stand out. The first favours simple methods that are cheap to run{cite(2)}; the second trades "
            f"cost for accuracy{cite(3)}. Forge test model: this text is a placeholder."]
    if name == "Related Work":
        body += ["", "### Themes", "", "- Methods" + cite(0) + cite(1), "- Evaluation" + cite(2), "- Data" + cite(4),
                 "", "One study is often cited without a source [@made2020up]."]
    if name == "Main Approaches" and not revised:
        body += ["", "| Approach | Cost | Data needs |", "|---|---|---|", "| Simple | Low | Small |", "| Large | High | Large |"]
    if name == "Results":
        nums = _mock_results(_mock_notes(prompt))
        if nums:
            body += ["", f"The method reaches {nums[0]} on the main measure" + (f", against {nums[1]} for the baseline" if len(nums) > 1 else "") + "."]
    for n, fid in re.findall(r"^Figure (\d+) \[\[(fig\d+)\]\]", prompt, re.M):
        body += ["", f"Figure {n} shows this at a glance.", "", f"[[{fid}]]"]
    if name in ("Main Approaches", "Discussion") and (not revised or "ALWAYS-UNSUPPORTED" in prompt):
        body += ["", "Earlier systems reached 97.3% accuracy on this task."]
    return "\n".join(body) + "\n"


def mock_answer(prompt: str, purpose: str | None, n_tokens: int, system: str = "") -> str:
    if purpose == "look":   # the art director's review of a screenshot
        return ("- The page title is the same size as the rest of the header; make the h1 larger and bolder.\n"
                "- The main action button blends in; make it the accent colour (button[type=submit] or .btn-primary).")
    paper = _mock_paper(system, prompt)
    if paper is not None:
        return paper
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
