"""Error reports to Sentry (plan section 18). Off unless SENTRY_DSN is set.

Only what is needed to find a bug is sent: the error, its stack trace and the request's method and
path. Never request bodies (prompts, code, provider keys), cookies, sign-in tokens, the user's email,
or the values of local variables. Text that looks like a key or token is masked as well.
"""
import re

SENSITIVE_HEADERS = {"authorization", "cookie", "set-cookie", "proxy-authorization", "x-api-key", "api-key"}

# Provider keys and tokens that could appear in an error message.
SECRET_RE = re.compile(
    r"(?:sk|pk|rk|gsk|xai|sk-ant|sk-or|nvapi|hf|ghp|gho|github_pat|AKIA|ASIA)[-_][A-Za-z0-9_\-]{8,}"   # sk-..., gsk_..., AKIA...
    r"|AIza[0-9A-Za-z_\-]{20,}"                                                               # Google API keys
    r"|eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}"                          # JWTs (sign-in tokens)
    r"|(?i:bearer)\s+[A-Za-z0-9._\-]{12,}"                                                     # Authorization: Bearer ...
    r"|postgres(?:ql)?(?:\+\w+)?://[^\s'\"]+"                                                  # database URLs with passwords
)


def mask(text):
    return SECRET_RE.sub("[hidden]", text) if isinstance(text, str) else text


def _mask_deep(value, depth=0):
    if depth > 6:
        return value
    if isinstance(value, str):
        return mask(value)
    if isinstance(value, list):
        return [_mask_deep(v, depth + 1) for v in value]
    if isinstance(value, dict):
        return {k: _mask_deep(v, depth + 1) for k, v in value.items()}
    return value


def scrub(event, _hint=None):
    """Sentry before_send: remove anything private from an error report."""
    req = event.get("request")
    if isinstance(req, dict):
        for k in ("data", "cookies", "query_string", "env"):
            req.pop(k, None)
        headers = req.get("headers")
        if isinstance(headers, dict):
            req["headers"] = {k: v for k, v in headers.items() if k.lower() not in SENSITIVE_HEADERS}
        if isinstance(req.get("url"), str):
            req["url"] = req["url"].split("?", 1)[0]
    event.pop("user", None)
    for exc in (event.get("exception") or {}).get("values") or []:
        exc["value"] = mask(exc.get("value"))
        for frame in (exc.get("stacktrace") or {}).get("frames") or []:
            frame.pop("vars", None)
    for crumb in (event.get("breadcrumbs") or {}).get("values") or []:
        crumb.pop("data", None)
        crumb["message"] = mask(crumb.get("message"))
    if isinstance(event.get("logentry"), dict):
        event["logentry"] = _mask_deep(event["logentry"])
    if "message" in event:
        event["message"] = mask(event["message"])
    event.pop("extra", None)
    return event


# What the Sentry SDK may collect on its own (SDK 3 "data_collection"). scrub() runs after it as well.
DATA_COLLECTION = {
    "user_info": False,
    "cookies": {"mode": "off"},
    "http_headers": {"request": {"mode": "allowlist", "terms": ["user-agent", "content-type", "content-length", "accept"]}},
    "http_bodies": [],
    "url_query_params": {"mode": "off"},
    "gen_ai": {"inputs": False, "outputs": False},   # prompts and answers that LiteLLM sees
    "mcp": {"inputs": False, "outputs": False},
    "database_query_data": False,
    "stack_frame_variables": False,
}


def init(settings, release: str) -> bool:
    """Turn on Sentry when SENTRY_DSN is set. Returns True when it is on."""
    if not settings.sentry_dsn:
        return False
    import sentry_sdk  # only imported when used

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        release=f"forge-api@{release}",
        data_collection=DATA_COLLECTION,
        max_request_body_size="never",
        traces_sample_rate=settings.sentry_traces_rate,
        before_send=scrub,
    )
    return True
