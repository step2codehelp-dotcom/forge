"""Turn any provider failure into one of Forge's error codes (plan section 7.2)."""
import json
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

CODES = ("quota_exceeded", "rate_limited", "auth_failed", "model_not_found", "provider_down",
         "context_too_long", "content_refused", "network", "maintenance", "not_allowed", "empty_answer")

# Why a Forge Cloud model was passed over, for the note the app shows ("DeepSeek has used up its quota, so...").
WHY_SKIPPED = {
    "quota_exceeded": "has used up its quota",
    "rate_limited": "is getting too many requests",
    "auth_failed": "did not accept the server's API key",
    "model_not_found": "is not available from its provider",
    "provider_down": "is not answering",
    "network": "could not be reached",
    "empty_answer": "sent back an empty answer",
}

# Errors where trying the next Forge Cloud model can help.
FALLBACK_CODES = {"quota_exceeded", "rate_limited", "provider_down", "network", "model_not_found", "auth_failed", "empty_answer"}

FRIENDLY = {
    "quota_exceeded": "The model's quota is used up.",
    "rate_limited": "The model is getting too many requests right now.",
    "auth_failed": "The provider didn't accept the API key.",
    "model_not_found": "The provider doesn't have that model, or the key can't use it.",
    "provider_down": "The provider had a problem.",
    "context_too_long": "The conversation is too long for this model.",
    "content_refused": "The provider refused this request.",
    "network": "The connection to the provider failed.",
    "empty_answer": "The model sent back an empty answer.",
}


@dataclass
class GatewayError(Exception):
    code: str
    message: str
    resets_at: datetime | None = None
    provider: str | None = None

    def event(self) -> dict:
        ev = {"type": "error", "code": self.code, "message": self.message}
        if self.resets_at:
            ev["resets_at"] = self.resets_at.isoformat().replace("+00:00", "Z")
        return ev


QUOTA_WORDS = re.compile(
    r"insufficient[_ ]quota|exceeded your current quota|quota exceeded|out of credits|insufficient credits|"
    r"credit balance|billing|payment required|per[- ]day|daily limit|free-models-per-day|requests per day|"
    r"resource_exhausted.*(day|quota)|quota.*(day|month)", re.I)
CONTEXT_WORDS = re.compile(r"context(_| )length|context window|maximum context|too many tokens|prompt is too long|"
                           r"reduce the length|input is too long", re.I)
REFUSAL_WORDS = re.compile(r"content[_ ]policy|content management policy|safety|flagged|blocked by", re.I)
MODEL_WORDS = re.compile(r"model.*(not found|does not exist|not supported|unknown|invalid|decommissioned)|"
                         r"no such model|unknown model|invalid model", re.I)


def _duration(text: str) -> float | None:
    """'36s', '1m12.5s', '6m0s', '250ms', '2h' -> seconds."""
    total, found = 0.0, False
    for num, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(ms|h|m|s)", text):
        found = True
        total += float(num) * {"ms": 0.001, "h": 3600, "m": 60, "s": 1}[unit]
    return total if found else None


def _reset_from_headers(headers, now: datetime) -> datetime | None:
    if not headers:
        return None
    get = lambda k: headers.get(k) or headers.get(k.lower()) if hasattr(headers, "get") else None  # noqa: E731
    ra = get("retry-after")
    if ra:
        ra = str(ra).strip()
        if ra.replace(".", "", 1).isdigit():
            return now + timedelta(seconds=float(ra))
        try:
            return parsedate_to_datetime(ra).astimezone(timezone.utc)
        except (TypeError, ValueError):
            pass
    reset = get("x-ratelimit-reset")
    if reset and str(reset).replace(".", "", 1).isdigit():
        v = float(reset)
        if v > 1e12:          # epoch milliseconds (OpenRouter)
            return datetime.fromtimestamp(v / 1000, timezone.utc)
        if v > 1e9:           # epoch seconds
            return datetime.fromtimestamp(v, timezone.utc)
        return now + timedelta(seconds=v)
    for k in ("x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"):
        d = _duration(str(get(k) or ""))
        if d is not None:
            return now + timedelta(seconds=d)
    return None


def _reset_from_text(text: str, now: datetime) -> datetime | None:
    m = re.search(r'retryDelay"?\s*[:=]\s*"?(\d+(?:\.\d+)?s)', text)          # Gemini
    if m:
        return now + timedelta(seconds=_duration(m.group(1)) or 0)
    m = re.search(r"(?:try again|retry) in\s+((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s)\s*)+)", text, re.I)  # OpenAI, Groq
    if m:
        d = _duration(m.group(1))
        if d is not None:
            return now + timedelta(seconds=d)
    return None


def _headers_of(exc) -> object:
    for attr in ("litellm_response_headers", "headers"):
        h = getattr(exc, attr, None)
        if h:
            return h
    resp = getattr(exc, "response", None)
    return getattr(resp, "headers", None)


def next_utc_midnight(now: datetime | None = None) -> datetime:
    now = now or datetime.now(timezone.utc)
    return (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)


def _short(text: str, secrets: list[str]) -> str:
    for s in secrets:
        if s and len(s) >= 6:
            text = text.replace(s, "••••")
    # LiteLLM prefixes messages like "litellm.RateLimitError: RateLimitError: OpenrouterException - {...}".
    text = text.strip()
    while True:
        cleaned = re.sub(r"^(?:litellm\.)?\w+(?:Error|Exception)\s*[:\-]\s*", "", text)
        if cleaned == text:
            break
        text = cleaned
    m = re.search(r'"message"\s*:\s*"((?:[^"\\]|\\.)*)"', text)
    if m:
        try:
            text = json.loads('"' + m.group(1) + '"')
        except ValueError:
            text = m.group(1)
    return text[:300]


def _limit_name(quota_id: str) -> str:
    """Gemini's quota ids in words: GenerateRequestsPerDayPerProjectPerModel-FreeTier -> requests per day (free tier)."""
    what = ("input tokens" if "InputToken" in quota_id else "output tokens" if "OutputToken" in quota_id
            else "tokens" if "Token" in quota_id else "requests")
    per = " per day" if "PerDay" in quota_id else " per minute" if "PerMinute" in quota_id else ""
    return what + per + (" (free tier)" if "FreeTier" in quota_id else "")


def normalize(exc: BaseException, provider: str | None = None, secrets: list[str] | None = None) -> GatewayError:
    if isinstance(exc, GatewayError):
        return exc
    now = datetime.now(timezone.utc)
    name = type(exc).__name__
    status = getattr(exc, "status_code", None)
    text = str(exc) or name
    lowered = text.lower()
    resets = _reset_from_headers(_headers_of(exc), now) or _reset_from_text(text, now)

    if name == "ContextWindowExceededError" or CONTEXT_WORDS.search(text):
        code = "context_too_long"
    elif name == "ContentPolicyViolationError" or (status == 400 and REFUSAL_WORDS.search(text)):
        code = "content_refused"
    elif name in ("AuthenticationError", "PermissionDeniedError") or status in (401, 403):
        code = "auth_failed"
    elif status == 402 or (name == "RateLimitError" or status == 429) and QUOTA_WORDS.search(text):
        code = "quota_exceeded"
    elif name == "RateLimitError" or status == 429:
        code = "rate_limited"
    elif name == "NotFoundError" or status == 404 or (status in (400, 422) and MODEL_WORDS.search(text)):
        code = "model_not_found"
    elif (name in ("APIConnectionError", "ConnectError", "ConnectTimeout", "MidStreamFallbackError")
          or "apiconnectionerror" in lowered or ("connection" in lowered and status is None)):
        code = "network"
    elif name in ("Timeout", "ReadTimeout", "TimeoutError"):
        code = "provider_down"
    else:
        code = "provider_down"

    # Gemini names the limits it hit after its links (cut from the short text): a limit per minute is a
    # short wait, not a quota used up until tomorrow.
    hit = sorted(set(re.findall(r'quotaId"?\s*[:=]\s*"?([A-Za-z-]+)', text)))
    if code == "quota_exceeded" and hit and all("PerMinute" in q for q in hit):
        code = "rate_limited"
        resets = resets or now + timedelta(seconds=60)
    if code == "quota_exceeded" and resets is None and ("day" in lowered or "daily" in lowered):
        resets = next_utc_midnight(now)
    detail = _short(text, secrets or [])
    if hit:
        names = list(dict.fromkeys(_limit_name(q) for q in hit))
        detail = re.split(r"\s*For more information", detail)[0].rstrip(". ") + ". Limit reached: " + ", ".join(names) + "."
    message = FRIENDLY[code]
    if detail and detail.lower() not in message.lower():
        message = f"{message} ({detail})"
    return GatewayError(code, message, resets, provider)
