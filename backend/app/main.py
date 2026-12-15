"""Forge API."""
import asyncio
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import __version__, autodelete, bootstrap, errorlog, metrics, monitoring
from .config import get_settings
from .db import engine
from .ai import gateway, registry
from .routers import (
    admin, admin_autodelete, admin_data, admin_export, admin_feedback, admin_guardrails, admin_monitor, admin_teams, ai,
    auth, chats, feedback, keys, mcp, monitor, notifications, papers, projects, runs, search, shares, teams, tools,
)

settings = get_settings()
settings.check_production()
monitoring.init(settings, __version__)
errorlog.install_log_handler()   # errors Forge logs go to the admin console's error log too


log = logging.getLogger("forge")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # The admin account comes from ADMIN_EMAIL / ADMIN_PASSWORD. A sleeping or unreachable database must
    # not stop the server from starting, so failures are logged and the server carries on.
    try:
        await asyncio.to_thread(bootstrap.ensure_admin)
    except Exception:  # noqa: BLE001
        log.exception("Couldn't set up the admin account at start-up; it will be tried again on the next start.")
    # LiteLLM takes several seconds of CPU to import: start it now so the first answer doesn't wait as long.
    try:
        wanted = settings.gateway_preload and await asyncio.to_thread(registry.platform_models)
    except Exception:  # noqa: BLE001
        wanted = settings.gateway_preload and bool(registry.env_platform_models())
    if wanted:
        gateway.preload_in_background()
    cleanup = asyncio.create_task(autodelete.keep_running())
    yield
    cleanup.cancel()


app = FastAPI(title="Forge API", version=__version__, lifespan=lifespan,
              docs_url="/api/docs" if settings.environment != "production" else None,
              redoc_url=None, openapi_url="/api/openapi.json" if settings.environment != "production" else None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)


@app.middleware("http")
async def measure(request: Request, call_next):
    """Counts and times every request for /api/metrics and the Monitoring page, and puts errors nobody
    caught in the error log."""
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as e:
        route = getattr(request.scope.get("route"), "path", None)
        metrics.observe_request(request.method, route, 500, time.perf_counter() - start)
        errorlog.report_exception(e, where=f"{request.method} {route or request.url.path}")
        raise
    route = getattr(request.scope.get("route"), "path", None)
    metrics.observe_request(request.method, route, response.status_code, time.perf_counter() - start)
    metrics.used_database(route)
    return response


@app.middleware("http")
async def limit_body_size(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > settings.max_request_bytes:
        return JSONResponse({"detail": "This request is too large."}, status_code=413)
    return await call_next(request)


@app.get("/api/health", tags=["health"])
def health(response: Response, db: int = 0):
    """Cheap uptime check. It does not touch the database (so Neon can sleep) unless ?db=1.
    With ?db=1 an unreachable database answers 503, so a plain uptime monitor raises an alert."""
    result = {"status": "ok", "version": __version__, "mock_ai": settings.mock_ai,
              "ai_gateway": "ready" if gateway.is_loaded() else "loading or idle"}
    if db:
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            result["database"] = "ok"
        except Exception:  # noqa: BLE001 - report, don't crash the health check
            result["database"] = "unreachable"
            result["status"] = "degraded"
            response.status_code = 503
    return result


app.include_router(auth.router)
app.include_router(chats.router)
app.include_router(projects.router)
app.include_router(ai.router)
app.include_router(keys.router)
app.include_router(runs.router)
app.include_router(feedback.router)
app.include_router(shares.router)
app.include_router(teams.router)
app.include_router(notifications.router)
app.include_router(search.router)
app.include_router(tools.router)
app.include_router(mcp.router)
app.include_router(papers.router)
app.include_router(admin.router)
app.include_router(admin_data.router)
app.include_router(admin_monitor.router)
app.include_router(admin_guardrails.router)
app.include_router(admin_feedback.router)
app.include_router(admin_autodelete.router)
app.include_router(admin_teams.router)
app.include_router(admin_export.router)
app.include_router(monitor.router)
