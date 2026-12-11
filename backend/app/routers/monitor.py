"""Public monitoring endpoints: /api/metrics for Grafana (needs the scrape token) and /api/errors, where
the website and the Windows app report their errors for the admin console's error log."""
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from .. import errorlog, metrics
from ..config import get_settings
from ..deps import client_ip
from ..ratelimit import SlidingWindow

router = APIRouter(prefix="/api", tags=["monitoring"])
settings = get_settings()
per_ip = SlidingWindow(limit=10, window_seconds=60)       # error reports from one address
everyone = SlidingWindow(limit=120, window_seconds=60)    # all error reports together


@router.get("/metrics", include_in_schema=False)
def prometheus_metrics(request: Request):
    """Prometheus text for Grafana Cloud's "Metrics Endpoint" (or any Prometheus). Send the token as
    "Authorization: Bearer <token>", or as the password with Basic auth."""
    if not metrics.enabled(settings.metrics_token):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Metrics are off. Make a token in the admin console, Monitoring.")
    if not metrics.token_ok(request.headers.get("authorization"), settings.metrics_token):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Send the metrics token.",
                            headers={"WWW-Authenticate": 'Bearer realm="forge-metrics"'})
    from ..ai import limits
    metrics.note_scrape()
    body = metrics.render({"answers_running": sum(limits.streams.active.values()), "queue": limits.gate.waiting()})
    return Response(body, media_type="text/plain; version=0.0.4; charset=utf-8",
                    headers={"Cache-Control": "no-store"})


class ClientError(BaseModel):
    source: Literal["web", "desktop"] = "web"
    kind: str = Field(default="Error", max_length=120)
    message: str = Field(default="", max_length=2000)
    stack: str = Field(default="", max_length=10000)
    where: str = Field(default="", max_length=500)       # the page path, without ? or #
    release: str = Field(default="", max_length=64)


@router.post("/errors", status_code=status.HTTP_204_NO_CONTENT, include_in_schema=False)
def client_error(body: ClientError, request: Request):
    """An error in the website or the Windows app. No sign-in needed (errors on the sign-in screen count
    too), so it is rate limited and everything is masked before it is stored."""
    if not body.message.strip() and not body.stack.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "An error report needs a message or a stack trace.")
    ip = client_ip(request)
    if per_ip.blocked(ip) or everyone.blocked("all"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many error reports.")
    per_ip.hit(ip)
    everyone.hit("all")
    where = body.where.split("?", 1)[0].split("#", 1)[0]
    first_line = next((ln.strip() for ln in body.stack.splitlines() if ln.strip()), "")
    errorlog.record(body.source, body.kind, body.message, body.stack, where, body.release,
                    detail=body.kind + " " + body.message[:200] + " " + first_line[:200])
    return Response(status_code=status.HTTP_204_NO_CONTENT)
