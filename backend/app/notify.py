"""Optional notification emails to the Forge team, sent through Resend's HTTP API.

Render's free plan blocks outgoing SMTP, so Forge uses an HTTP email API instead. With no RESEND_API_KEY
or SUPPORT_EMAIL nothing is sent, and the admin console is the only place requests appear.
"""
import logging
import threading

import httpx

from .config import get_settings

log = logging.getLogger("forge.notify")
RESEND_URL = "https://api.resend.com/emails"


def enabled() -> bool:
    s = get_settings()
    return bool(s.resend_api_key.strip() and s.support_email.strip())


def _send(subject: str, text: str) -> None:
    s = get_settings()
    try:
        r = httpx.post(RESEND_URL, timeout=15, headers={"Authorization": f"Bearer {s.resend_api_key.strip()}"},
                       json={"from": s.notify_from, "to": [s.support_email.strip()], "subject": subject, "text": text})
        if r.status_code >= 300:
            log.warning("The notification email wasn't sent: Resend answered %s.", r.status_code)
    except httpx.HTTPError as e:
        log.warning("The notification email wasn't sent: %s.", type(e).__name__)


def to_team(subject: str, text: str) -> bool:
    """Email the Forge team in the background. Returns whether an email is being sent."""
    if not enabled():
        return False
    threading.Thread(target=_send, args=(subject, text), daemon=True).start()
    return True
