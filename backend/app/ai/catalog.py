"""Ask a provider which models a key can use, for the admin console's model picker.

Most providers answer the OpenAI-style GET /models; Anthropic and Gemini have their own. Providers that
have no list (Azure, Bedrock, Perplexity ...) return listed=False, and the admin types model ids instead.
Listing models costs nothing, so it is also how a key is tested when the provider supports it.
"""
import re
from dataclasses import dataclass

import httpx

from . import registry
from .secrets import UnsafeUrl, check_base_url

TIMEOUT = 15.0
MAX_MODELS = 600

# OpenAI-style /models endpoints, used when the key has no base URL of its own.
OPENAI_STYLE = {
    "openai": "https://api.openai.com/v1",
    "groq": "https://api.groq.com/openai/v1",
    "openrouter": "https://openrouter.ai/api/v1",
    "together": "https://api.together.xyz/v1",
    "deepseek": "https://api.deepseek.com",
    "mistral": "https://api.mistral.ai/v1",
    "codestral": "https://codestral.mistral.ai/v1",
    "xai": "https://api.x.ai/v1",
    "deepinfra": "https://api.deepinfra.com/v1/openai",
    "fireworks_ai": "https://api.fireworks.ai/inference/v1",
    "cerebras": "https://api.cerebras.ai/v1",
    "nvidia_nim": "https://integrate.api.nvidia.com/v1",
    "sambanova": "https://api.sambanova.ai/v1",
    "hyperbolic": "https://api.hyperbolic.xyz/v1",
    "moonshot": "https://api.moonshot.ai/v1",
    "novita": "https://api.novita.ai/v3/openai",
}
# Not chat models: hidden from the picker (the admin can still type any id).
NOT_CHAT = re.compile(r"embed|whisper|tts|dall-e|moderation|transcri|rerank|image-gen|text-to-speech|speech", re.I)


class ListError(Exception):
    """The provider answered, but not with a model list (bad key, wrong URL ...)."""


@dataclass
class Listed:
    listed: bool                 # False: this provider has no model list; type model ids instead
    models: list[dict]           # [{"id", "name"}]
    message: str = ""


def can_list(provider: registry.Provider, values: dict[str, str]) -> bool:
    return (provider.id in OPENAI_STYLE or provider.id in ("anthropic", "gemini")
            or (bool(values.get("api_base")) and provider.id not in ("azure", "bedrock")))


def _clean(items: list[dict]) -> list[dict]:
    seen, out = set(), []
    for m in items:
        mid = str(m.get("id") or "").strip()
        if not mid or mid in seen or NOT_CHAT.search(mid) or len(mid) > 200:
            continue
        seen.add(mid)
        name = str(m.get("name") or "").strip()
        out.append({"id": mid, "name": name if name and name != mid else ""})
    out.sort(key=lambda m: m["id"].lower())
    return out[:MAX_MODELS]


def _explain(r: httpx.Response) -> str:
    if r.status_code in (401, 403):
        return "The provider didn't accept this key."
    if r.status_code == 404:
        return "That address has no model list. Check the base URL."
    if r.status_code == 429:
        return "The provider is rate limiting this key right now. Try again in a minute."
    return f"The provider answered with error {r.status_code}."


async def list_models(provider: registry.Provider, values: dict[str, str]) -> Listed:
    if not can_list(provider, values):
        return Listed(False, [], f"{provider.name} doesn't publish a model list. Type the model ids you want.")
    key = values.get("api_key", "")
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as http:
        try:
            if provider.id == "anthropic":
                r = await http.get("https://api.anthropic.com/v1/models", params={"limit": 1000},
                                   headers={"x-api-key": key, "anthropic-version": "2023-06-01"})
                if r.status_code != 200:
                    raise ListError(_explain(r))
                return Listed(True, _clean([{"id": m.get("id"), "name": m.get("display_name")}
                                            for m in r.json().get("data", [])]))
            if provider.id == "gemini":
                r = await http.get("https://generativelanguage.googleapis.com/v1beta/models",
                                   params={"pageSize": 1000}, headers={"x-goog-api-key": key})
                if r.status_code != 200:
                    raise ListError(_explain(r))
                items = [{"id": str(m.get("name", "")).removeprefix("models/"), "name": m.get("displayName")}
                         for m in r.json().get("models", [])
                         if "generateContent" in (m.get("supportedGenerationMethods") or [])]
                return Listed(True, _clean(items))

            base = values.get("api_base") or OPENAI_STYLE.get(provider.id, "")
            try:
                base = check_base_url(base)   # the admin's URL too: never let the server call internal addresses
            except UnsafeUrl as e:
                raise ListError(str(e)) from None
            headers = {"Authorization": f"Bearer {key}"} if key else {}
            r = await http.get(base.rstrip("/") + "/models", headers=headers)
            if r.status_code != 200:
                raise ListError(_explain(r))
            data = r.json()
            items = data.get("data", []) if isinstance(data, dict) else data if isinstance(data, list) else []
            return Listed(True, _clean([{"id": m.get("id"), "name": m.get("name") or m.get("display_name")}
                                        for m in items if isinstance(m, dict)]))
        except httpx.TimeoutException:
            raise ListError(f"{provider.name} didn't answer within {int(TIMEOUT)} seconds.") from None
        except httpx.HTTPError:
            raise ListError(f"Couldn't connect to {provider.name}. Check the address and the server's internet access.") from None
        except ValueError:
            raise ListError(f"{provider.name} answered with something that isn't a model list.") from None


# ---------------------------------------------------------------- what is left on a key
# Only some providers tell a normal key how much is left; the others need their dashboard.
BALANCE_PROVIDERS = ("openrouter", "deepseek")


def _num(v) -> float | None:
    try:
        return None if v is None else round(float(v), 4)
    except (TypeError, ValueError):
        return None


async def balance(provider: registry.Provider, values: dict[str, str]) -> dict | None:
    """What the provider says is left on this key: OpenRouter (credit limit, spend, free-model requests
    today) and DeepSeek (account balance). None for providers that don't say. Raises ListError."""
    if provider.id not in BALANCE_PROVIDERS or values.get("api_base"):
        return None
    key = values.get("api_key", "")
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as http:
        try:
            if provider.id == "openrouter":
                r = await http.get("https://openrouter.ai/api/v1/key", headers={"Authorization": f"Bearer {key}"})
                if r.status_code != 200:
                    raise ListError(_explain(r))
                d = r.json().get("data") or {}
                free = d.get("free_model_daily_requests") or {}
                budget = d.get("effective_budget") or {}
                left = d.get("limit_remaining")
                return {"currency": "USD",
                        "left": _num(left if left is not None else budget.get("remaining_usd")),
                        "spent_today": _num(d.get("usage_daily")), "spent_month": _num(d.get("usage_monthly")),
                        "free_left": _num(free.get("remaining")), "free_limit": _num(free.get("limit")),
                        "free_tier": bool(d.get("is_free_tier"))}
            r = await http.get("https://api.deepseek.com/user/balance", headers={"Authorization": f"Bearer {key}"})
            if r.status_code != 200:
                raise ListError(_explain(r))
            d = r.json()
            infos = [i for i in d.get("balance_infos") or [] if isinstance(i, dict)]
            pick = next((i for i in infos if i.get("currency") == "USD"), infos[0] if infos else {})
            return {"currency": str(pick.get("currency") or "USD")[:8], "left": _num(pick.get("total_balance")) or 0.0,
                    "available": bool(d.get("is_available"))}
        except httpx.TimeoutException:
            raise ListError(f"{provider.name} didn't answer in time.") from None
        except httpx.HTTPError:
            raise ListError(f"Couldn't reach {provider.name}.") from None
        except (ValueError, AttributeError):
            raise ListError(f"{provider.name} answered with something unexpected.") from None
