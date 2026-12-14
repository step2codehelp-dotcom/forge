"""AI endpoints: the model list, today's quota, and streaming answers (Forge Cloud, My key, test mode).

Local models (Ollama) don't come through here: the browser or desktop app talks to Ollama directly.
"""
import asyncio
import json
import logging
import re
import uuid
from contextlib import aclosing
from datetime import datetime, timezone
from functools import partial

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import access, appsettings, budget, metrics
from ..ai import gateway, guardrails, limits, registry
from ..ai.errors import FALLBACK_CODES, WHY_SKIPPED, GatewayError
from ..ai.secrets import KeyStoreUnavailable, UnsafeUrl, check_base_url, decrypt
from ..config import get_settings
from ..db import SessionLocal, get_db
from ..deps import get_current_user
from ..models import ApiKey, User
from ..schemas import StreamIn
from . import search

router = APIRouter(prefix="/api/ai", tags=["ai"])
settings = get_settings()
log = logging.getLogger("forge.ai")

MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@+\-]{0,127}$")
NO_KEY = "forge-no-key"   # sent when a self-hosted server needs no key, so LiteLLM never falls back to server env keys


def sse(event: dict) -> str:
    return "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"


# ---------------------------------------------------------------- model list and quota
def _platform_entries() -> list[registry.PlatformModel]:
    models = registry.platform_models()
    if not appsettings.get("test_model"):
        models = [m for m in models if m.litellm_model != "mock"]
    return models


def _rest_json(model: str) -> dict | None:
    """Why a Forge Cloud model is resting and until when (it failed lately), or None."""
    rest = limits.cooldowns.resting(model)
    if rest is None:
        return None
    until, code = rest
    return {"code": code, "reason": WHY_SKIPPED.get(code, "is resting"), "until": until.isoformat()}


def _platform_json(m: registry.PlatformModel) -> dict:
    out = {"id": m.key, "name": m.label, "provider": m.provider_name, "vision": m.vision,
           "size": registry.model_tier(m.litellm_model, m.name)}
    rest = _rest_json(m.litellm_model)
    if rest:
        out["resting"] = rest
    return out


def _back_in(model: str) -> str:
    rest = limits.cooldowns.resting(model)
    if rest is None:
        return ""
    mins = max(1, round((rest[0] - datetime.now(timezone.utc)).total_seconds() / 60))
    return f" (back in about {mins} min)" if mins < 120 else f" (back in about {round(mins / 60)} hours)"


@router.get("/models")
def models(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    saved = {r.provider: r.last4 for r in db.scalars(select(ApiKey).where(ApiKey.user_id == user.id))}
    platform = _platform_entries()
    a = appsettings.get_all()
    guard = guardrails.public_summary(guardrails.config(), user.is_admin)

    def provider_json(p: registry.Provider) -> dict:
        return {
            "id": p.id, "name": p.name, "section": p.section, "note": p.note,
            "model_placeholder": p.model_placeholder,
            "fields": [{"name": f.name, "label": f.label, "secret": f.secret, "required": f.required,
                        "placeholder": f.placeholder} for f in p.fields],
            "models": [{"id": m.id, "name": m.name or m.id, "code": m.code} for m in p.models],
            "saved": p.id in saved, "last4": saved.get(p.id),
        }

    return {
        "platform": {
            "available": bool(platform),
            "models": [_platform_json(m) for m in platform],
            "code_model": _code_model(platform),
            "notice": registry.platform_notice(platform),
            "quota": limits.quota_status(user.id),
        },
        "mock": bool(a["test_model"]),
        "allow_byok": bool(a["allow_byok"]),
        "allow_share": bool(a["allow_share"]),
        # The server can't check Local models, so the admin can hide them while guardrails are on.
        "allow_local": bool(a["allow_local"]) and not (guard["on"] and guard.get("local_hidden")),
        "guardrails": guard,
        "maintenance": bool(a["maintenance"]),
        "maintenance_message": a["maintenance_message"],
        # Chats and projects nobody changes for this many days are deleted (the app shows a note and a countdown).
        "auto_delete": {"on": True, "days": a["auto_delete_days"]} if a["auto_delete"] else {"on": False},
        "search": search.provider_name() is not None,
        "papers": get_settings().papers_enabled,   # Paper mode's reference search
        "tex": bool(get_settings().tex_url),       # Paper mode's venue-format PDF (forge-tex)
        "providers": [provider_json(p) for p in registry.ALL] if a["allow_byok"] else [],
    }


@router.get("/quota")
def quota(user: User = Depends(get_current_user)):
    return limits.quota_status(user.id)


# ---------------------------------------------------------------- choosing what to call
def _code_model(entries: list[registry.PlatformModel]) -> str | None:
    """The model the admin chose for Code mode, while it is still one of Forge Cloud's models."""
    key = appsettings.get("code_model")
    return key if key and any(m.key == key for m in entries) else None


def _platform_targets(preferred: str, purpose: str | None = None) -> list[gateway.Target]:
    entries = _platform_entries()
    if not entries:
        raise GatewayError("provider_down", "Forge Cloud isn't set up on this server yet. Use My key or Local.")
    if preferred == "auto" and purpose == "code":
        preferred = _code_model(entries) or preferred   # Code mode starts with the admin's code model
    if purpose == "look":   # the art director needs a model that can see the screenshot
        entries = [m for m in entries if m.vision]
        if not entries:
            raise GatewayError("model_not_found", "None of the Forge Cloud models can look at pictures.")
    if purpose == "code":   # a small model builds a basic-looking app: after the chosen one, the biggest first
        rank = {"large": 0, "standard": 1, "small": 2}
        entries.sort(key=lambda m: rank[registry.model_tier(m.litellm_model, m.name)])
    entries.sort(key=lambda m: m.key != preferred)      # stable: the chosen model first, then the list order
    cap = settings.max_output_tokens
    return [gateway.Target(model=m.litellm_model, provider=m.provider, label=m.label, kwargs=dict(m.extra),
                           max_tokens=min(cap, m.max_output or cap)) for m in entries]


def _load_key(user_id: uuid.UUID, provider_id: str) -> dict[str, str] | None:
    with SessionLocal() as db:
        row = db.get(ApiKey, (user_id, provider_id))
        return decrypt(row.ciphertext) if row else None


async def _byok_target(user_id: uuid.UUID, provider_id: str | None, model: str) -> gateway.Target:
    provider = registry.get_provider(provider_id or "")
    if provider is None:
        raise GatewayError("model_not_found", "Pick a provider for My key.")
    if not MODEL_ID.match(model) or model == "auto":
        raise GatewayError("model_not_found", f"Choose a model for {provider.name} in Models and keys." if model in ("", "auto")
                           else f"\u201c{model[:80]}\u201d is a model name, not a model id. Pick the model from the list in Models and keys.")
    try:
        values = await asyncio.to_thread(_load_key, user_id, provider.id)
    except KeyStoreUnavailable as e:
        raise GatewayError("auth_failed", str(e), provider=provider.id) from None
    if values is None:
        raise GatewayError("auth_failed", f"Add your {provider.name} key first (key button at the top).", provider=provider.id)
    kwargs: dict[str, str] = {}
    for f in provider.fields:
        v = values.get(f.name)
        if not v:
            continue
        if f.url:
            try:   # checked again on every use: DNS could have changed since the key was saved
                v = await asyncio.to_thread(check_base_url, v)
            except UnsafeUrl as e:
                raise GatewayError("network", str(e), provider=provider.id) from None
        kwargs[f.name] = v
    if any(f.name == "api_key" for f in provider.fields) and not kwargs.get("api_key"):
        kwargs["api_key"] = NO_KEY
    known = registry.find_model(provider, model)
    cap = settings.max_output_tokens
    return gateway.Target(model=f"{provider.litellm}/{model}", provider=provider.id,
                          label=f"{provider.name} · {known.name if known and known.name else model}",
                          kwargs=kwargs, max_tokens=min(cap, (known.max_output if known else None) or cap))


def _run(target: gateway.Target, messages: list[dict], purpose: str | None, images: list[str] | None = None):
    if target.model == "mock":
        return gateway.mock_stream(messages, purpose)
    return gateway.stream_target(gateway.for_purpose(target, purpose), _with_images(messages, images) if images else messages)


def _with_images(messages: list[dict], images: list[str]) -> list[dict]:
    """The last user message as text plus pictures, in the OpenAI format LiteLLM passes to every provider."""
    out = [dict(m) for m in messages]
    for m in reversed(out):
        if m["role"] == "user":
            m["content"] = [{"type": "text", "text": m["content"]}] + [{"type": "image_url", "image_url": {"url": u}} for u in images]
            break
    return out


def _estimate(messages: list[dict], out_chars: int) -> dict:
    return {"in": sum(len(m["content"]) for m in messages) // 4, "out": out_chars // 4}


def _team_of(user_id, chat_id):
    try:
        with SessionLocal() as db:
            return access.usage_team(db, user_id, chat_id)
    except Exception:  # noqa: BLE001 - counting for a team must never stop an answer
        log.exception("couldn't find the chat's team")
        return None


def _record(row_id, user_id, mode, target, usage, team_id=None) -> None:
    """Runs after the answer (or after the user left): never awaited, so it survives cancellation."""
    try:
        if usage is None:
            limits.release_prompt(row_id)
        else:
            limits.finish_usage(row_id, user_id=user_id, mode=mode, provider=target.provider if target else "?",
                                model=target.model if target else "?", tokens_in=usage["in"], tokens_out=usage["out"],
                                team_id=team_id)
            if mode == "platform":
                budget.check_alerts()
    except Exception:  # noqa: BLE001
        log.exception("couldn't record AI usage")


# ---------------------------------------------------------------- streaming
@router.post("/stream")
async def stream(body: StreamIn, user: User = Depends(get_current_user)):
    user_id, mode = user.id, body.mode
    messages = [{"role": m.role, "content": m.content} for m in body.messages]
    # Pictures go only with the art director's request, on the last message (a screenshot of the preview).
    images = body.messages[-1].images if body.purpose == "look" and body.messages[-1].role == "user" else []
    admin_settings = appsettings.get_all()
    stream_limit = appsettings.effective_limits(user)["limit_streams"] or 1000   # None or 0 = no limit
    is_admin = user.is_admin
    guard = guardrails.active(is_admin)   # None: guardrails are off (or skip admins)
    team_id = await asyncio.to_thread(_team_of, user_id, body.chat_id) if body.chat_id else None

    async def events():
        nonlocal messages
        row_id = None         # the reserved Forge Cloud prompt (counts against today's quota)
        flt = None            # the guardrails' answer filter
        guard_events: list = []
        guard_hidden = 0
        target = None
        final_usage = None    # token counts reported by the provider
        out_chars = 0         # answer text sent so far
        outcome = "stopped"   # for /api/metrics: ok, an error code, or stopped (the person left)
        try:
            with limits.streams.hold(user_id, stream_limit):
                if admin_settings["maintenance"] and not is_admin:
                    raise GatewayError("maintenance", admin_settings["maintenance_message"].strip() or
                                       "Forge is down for maintenance. Your chats and files are safe; try again soon.")
                if sum(len(m["content"]) for m in messages) > settings.max_input_chars:
                    raise GatewayError("context_too_long", "This conversation is too long to send. Start a new chat, "
                                       "or remove some files from the project.")
                if guard is not None:   # before the prompt is counted: a blocked request costs nothing
                    checked = await guardrails.check_input(guard, messages, body.request, body.purpose, user_id, body.doc_id)
                    guard_events.extend(checked.events)
                    if checked.blocked:
                        raise GatewayError("guardrail", checked.blocked["message"])
                    messages, guard_hidden = checked.messages, checked.hidden
                    flt = guardrails.OutputFilter(guard, body.purpose)
                if mode == "mock":
                    if not admin_settings["test_model"]:
                        raise GatewayError("model_not_found", "The Forge test model is turned off on this server.")
                    targets = [gateway.Target(model="mock", provider="mock", label="Forge test model")]
                elif mode == "byok":
                    if not admin_settings["allow_byok"]:
                        raise GatewayError("not_allowed", "Your admin turned off personal keys here. Use Forge Cloud instead.")
                    targets = [await _byok_target(user_id, body.provider, body.model)]
                    if body.purpose == "look" and not registry.can_see(body.model):
                        raise GatewayError("model_not_found", f"{body.model[:80]} can't look at pictures.")
                else:
                    targets = _platform_targets(body.model, body.purpose)
                    row_id = await asyncio.to_thread(limits.reserve_prompt, user_id, body.doc_id, body.purpose, team_id)
                    async with aclosing(limits.gate.wait(settings.queue_max_wait_s)) as waiting:
                        async for position, eta in waiting:
                            yield sse({"type": "queue", "position": position, "eta_s": eta})

                usable = [t for t in targets if mode != "platform" or not limits.cooldowns.skip(t.model)]
                if not usable:
                    resets, code = limits.cooldowns.soonest([t.model for t in targets])
                    raise GatewayError(code if code in ("quota_exceeded", "rate_limited") else "rate_limited",
                                       "All Forge Cloud models are busy or out of quota right now. "
                                       "Switch to My key or Local, or try again later.", resets)
                if mode == "platform" and targets[0] not in usable:
                    # The chosen (or first) model is resting after an error: say why, not just "busy".
                    first = targets[0]
                    _, code = limits.cooldowns.resting(first.model) or (None, "rate_limited")
                    yield sse({"type": "notice", "code": code, "model": first.label, "next": usable[0].label,
                               "text": f"{first.label} {WHY_SKIPPED.get(code, 'is resting')}{_back_in(first.model)}, "
                                       f"so Forge Cloud is using {usable[0].label}."})
                if not gateway.is_loaded() and any(t.model != "mock" for t in usable):
                    yield sse({"type": "status", "text": "Starting the AI gateway…"})

                done = {"type": "done", "stop_reason": "end"}
                for i, t in enumerate(usable):
                    target = t
                    yield sse({"type": "start", "mode": mode, "provider": t.provider, "model": t.model, "label": t.label})
                    try:
                        async with aclosing(_run(t, messages, body.purpose, images)) as answer:
                            async for kind, data in answer:
                                if kind == "delta":
                                    out_chars += len(data)
                                    text = flt.feed(data) if flt is not None else data
                                    if text:
                                        yield sse({"type": "delta", "text": text})
                                    if flt is not None and flt.blocked:
                                        break
                                else:
                                    final_usage = data["usage"]
                                    done["stop_reason"] = data["stop_reason"]
                        # A thinking model can spend the whole token limit thinking and answer nothing: the next model tries.
                        if mode == "platform" and not out_chars and not (flt is not None and flt.blocked):
                            raise GatewayError("empty_answer", f"{t.label} sent back an empty answer.")
                        if mode == "platform":
                            limits.cooldowns.ok(t.model)
                        break
                    except GatewayError as e:
                        if mode == "platform":
                            limits.cooldowns.cool(t.model, e.code, e.resets_at)
                        last = i == len(usable) - 1
                        if out_chars or mode != "platform" or e.code not in FALLBACK_CODES or last:
                            if mode == "platform" and len(usable) > 1 and not out_chars and e.code in FALLBACK_CODES:
                                e.message = ("All Forge Cloud models are busy or out of quota right now. "
                                             "Switch to My key or Local, or try again later.")
                            raise
                        log.info("forge cloud fallback from %s: %s", t.model, e.code)
                        metrics.observe_fallback()
                        nxt = usable[i + 1].label
                        yield sse({"type": "notice", "code": e.code, "model": t.label, "next": nxt,
                                   "text": f"{t.label} {WHY_SKIPPED.get(e.code, 'failed')}, so Forge Cloud switched to {nxt}."})
                if flt is not None:
                    if not flt.blocked:
                        if flt.strict:
                            yield sse({"type": "status", "text": "Guardrails are checking the answer…"})
                        rest = await flt.finish()
                        if rest:
                            yield sse({"type": "delta", "text": rest})
                    guard_hidden += flt.hidden
                    if flt.blocked:
                        raise GatewayError("guardrail", flt.blocked["message"])
                done["usage"] = final_usage or _estimate(messages, out_chars)
                flagged = sorted({guardrails.RULES[r]["label"] for r, act, _ in guard_events + (flt.events if flt else [])
                                  if act == "warn"})
                if guard_hidden or flagged:   # the app shows "N items hidden by guardrails" / what was flagged
                    done["guard"] = {"hidden": guard_hidden, "flagged": flagged}
                if mode == "platform":
                    done["quota"] = await asyncio.to_thread(limits.quota_status, user_id)
                outcome = "ok"
                yield sse(done)
        except GatewayError as e:
            outcome = e.code
            ev = e.event()
            ev["partial"] = bool(out_chars)
            yield sse(ev)
        except Exception:  # noqa: BLE001 - the stream must end with an event, never a broken connection
            outcome = "server_error"
            log.exception("AI stream failed")
            yield sse({"type": "error", "code": "provider_down", "message": "Something went wrong on the Forge server.",
                       "partial": bool(out_chars)})
        finally:
            # A prompt counts (and is recorded) only if some answer arrived. Not awaited: this also runs
            # when the user closed the connection and the stream was cancelled.
            usage = (final_usage or _estimate(messages, out_chars)) if out_chars else None
            metrics.observe_answer(mode, outcome, usage)
            if row_id is not None or usage is not None:
                asyncio.get_running_loop().run_in_executor(None, partial(_record, row_id, user_id, mode, target, usage, team_id))
            guard_events += flt.events if flt is not None else []
            if guard_events:
                asyncio.get_running_loop().run_in_executor(
                    None, partial(guardrails.record, user_id, body.purpose, guard_events, body.doc_id))

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
