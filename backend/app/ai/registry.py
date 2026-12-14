"""Which providers and models Forge offers (plan section 7.3).

Model lists are suggestions shown in the menu; users can type any model id their provider offers.
Providers are listed only if they are chat APIs we recognise (section 7.4: no subscription logins,
no uncensored models, nothing unknown).
"""
import hashlib
import json
import re
from dataclasses import dataclass, field
from urllib.parse import urlparse

from ..config import get_settings


@dataclass(frozen=True)
class Field:
    name: str                 # passed to LiteLLM as a keyword argument
    label: str
    secret: bool = False
    required: bool = True
    placeholder: str = ""
    url: bool = False         # checked so "My key" can't be pointed at private networks


@dataclass(frozen=True)
class Model:
    id: str
    name: str = ""
    code: bool = False        # "Recommended for code"
    context: int | None = None
    max_output: int | None = None


@dataclass(frozen=True)
class Provider:
    id: str                   # Forge's id, used in URLs and the api_keys table
    name: str
    litellm: str              # LiteLLM provider prefix
    section: str              # featured | selfhosted | more
    fields: tuple[Field, ...]
    models: tuple[Model, ...] = ()
    note: str = ""
    model_placeholder: str = "model id"


KEY = Field("api_key", "API key", secret=True)
KEY_OPTIONAL = Field("api_key", "API key (if the server needs one)", secret=True, required=False)
BASE_OPTIONAL = Field("api_base", "Base URL (optional)", required=False, placeholder="https://…", url=True)

FEATURED = (
    Provider("openai", "OpenAI", "openai", "featured", (KEY,), (
        Model("gpt-5", "GPT-5", code=True),
        Model("gpt-5-mini", "GPT-5 mini", code=True),
        Model("gpt-4.1-mini", "GPT-4.1 mini"),
    )),
    Provider("anthropic", "Anthropic", "anthropic", "featured", (KEY,), (
        Model("claude-opus-5-5", "Claude Opus 5.5", code=True),
        Model("claude-sonnet-5-5", "Claude Sonnet 5.5", code=True),
        Model("claude-haiku-5-5", "Claude Haiku 5.5"),
    )),
    Provider("gemini", "Google Gemini", "gemini", "featured", (KEY,), (
        Model("gemini-2.5-pro", "Gemini 2.5 Pro", code=True),
        Model("gemini-2.5-flash", "Gemini 2.5 Flash", code=True),
    ), note="On Google's free tier, prompts may be used to improve Google's products. Use test data only."),
    Provider("azure", "Azure OpenAI", "azure", "featured", (
        KEY,
        Field("api_base", "Endpoint", placeholder="https://YOUR-RESOURCE.openai.azure.com", url=True),
        Field("api_version", "API version", placeholder="2025-04-01-preview"),
    ), model_placeholder="your deployment name"),
    Provider("bedrock", "AWS Bedrock", "bedrock", "featured", (
        Field("aws_access_key_id", "Access key ID", secret=True),
        Field("aws_secret_access_key", "Secret access key", secret=True),
        Field("aws_region_name", "Region", placeholder="us-east-1"),
    ), model_placeholder="Bedrock model id or inference profile"),
    Provider("mistral", "Mistral", "mistral", "featured", (KEY,), (
        Model("codestral-latest", "Codestral", code=True),
        Model("mistral-large-latest", "Mistral Large"),
        Model("mistral-small-latest", "Mistral Small"),
    )),
    Provider("deepseek", "DeepSeek", "deepseek", "featured", (KEY,), (
        Model("deepseek-chat", "DeepSeek Chat", code=True, max_output=8192),
        Model("deepseek-reasoner", "DeepSeek Reasoner"),
    )),
    Provider("groq", "Groq", "groq", "featured", (KEY,), (
        Model("openai/gpt-oss-120b", "GPT-OSS 120B", code=True),
        Model("llama-3.3-70b-versatile", "Llama 3.3 70B"),
        Model("qwen/qwen3-32b", "Qwen3 32B"),
    ), note="Groq's free tier allows only a few thousand tokens a minute, so long answers may pause."),
    Provider("openrouter", "OpenRouter", "openrouter", "featured", (KEY,), (
        Model("qwen/qwen3-coder:free", "Qwen3 Coder (free)", code=True),
        Model("openai/gpt-oss-120b:free", "GPT-OSS 120B (free)"),
    ), note="Free models: about 20 requests a minute and 50 a day (1,000 a day after a one-time $10 credit)."),
    Provider("together", "Together AI", "together_ai", "featured", (KEY,), (
        Model("Qwen/Qwen3-Coder-480B-A35B-Instruct-FP8", "Qwen3 Coder 480B", code=True),
        Model("meta-llama/Llama-3.3-70B-Instruct-Turbo", "Llama 3.3 70B Turbo"),
    )),
    Provider("xai", "xAI", "xai", "featured", (KEY,), (
        Model("grok-code-fast-1", "Grok Code Fast", code=True),
        Model("grok-4", "Grok 4", code=True),
    )),
    Provider("sarvam", "Sarvam AI", "sarvam", "featured", (KEY,), (
        Model("sarvam-m", "Sarvam-M"),
    )),
)

SELF_HOSTED = (
    Provider("vllm", "vLLM server", "hosted_vllm", "selfhosted", (
        Field("api_base", "Server URL", placeholder="https://your-gpu-server/v1", url=True),
        KEY_OPTIONAL,
    ), (Model("Qwen/Qwen2.5-Coder-14B-Instruct", "Qwen2.5 Coder 14B", code=True),),
        note="The Forge server must be able to reach this URL."),
    Provider("nvidia_nim", "NVIDIA NIM", "nvidia_nim", "selfhosted", (KEY, BASE_OPTIONAL), (
        Model("qwen/qwen2.5-coder-32b-instruct", "Qwen2.5 Coder 32B", code=True),
        Model("meta/llama-3.3-70b-instruct", "Llama 3.3 70B"),
    )),
    Provider("openai_compatible", "OpenAI-compatible URL", "openai", "selfhosted", (
        Field("api_base", "Base URL", placeholder="https://your-gateway.example.com/v1", url=True),
        KEY_OPTIONAL,
    ), note="Any server that speaks the OpenAI chat API, such as an internal LiteLLM gateway or LM Studio. "
            "The Forge server must be able to reach it.", model_placeholder="model name on that server"),
)

# Other chat providers LiteLLM supports that work with a key and an optional base URL ("Advanced").
_MORE = [
    ("ai21", "AI21"), ("azure_ai", "Azure AI Foundry"), ("baseten", "Baseten"), ("cerebras", "Cerebras"),
    ("codestral", "Codestral (Mistral)"), ("cohere_chat", "Cohere"), ("dashscope", "Alibaba Cloud (Qwen)"),
    ("deepinfra", "DeepInfra"), ("featherless_ai", "Featherless"), ("fireworks_ai", "Fireworks AI"),
    ("friendliai", "FriendliAI"), ("github", "GitHub Models"), ("huggingface", "Hugging Face"),
    ("hyperbolic", "Hyperbolic"), ("inception", "Inception (Mercury)"), ("lambda_ai", "Lambda"),
    ("meta_llama", "Meta Llama API"), ("minimax", "MiniMax"), ("moonshot", "Moonshot (Kimi)"),
    ("nebius", "Nebius AI Studio"), ("novita", "Novita AI"), ("nscale", "Nscale"), ("ovhcloud", "OVHcloud"),
    ("perplexity", "Perplexity"), ("replicate", "Replicate"), ("sambanova", "SambaNova"),
    ("scaleway", "Scaleway"), ("vercel_ai_gateway", "Vercel AI Gateway"), ("volcengine", "Volcengine (ByteDance)"),
    ("wandb", "Weights & Biases Inference"), ("zai", "Z.ai (GLM)"),
]
MORE = tuple(Provider(pid, name, pid, "more", (KEY, BASE_OPTIONAL)) for pid, name in _MORE)

ALL: tuple[Provider, ...] = FEATURED + SELF_HOSTED + MORE
BY_ID: dict[str, Provider] = {p.id: p for p in ALL}

# Section 7.4: never offered, even if LiteLLM supports them.
BLOCKED = {"chatgpt", "github_copilot", "microsoft_365_copilot", "abliteration", "refuseless", "gigachat", "palm"}


def get_provider(provider_id: str) -> Provider | None:
    return BY_ID.get(provider_id)


def find_model(provider: Provider, model_id: str) -> Model | None:
    return next((m for m in provider.models if m.id == model_id), None)


# ---------------------------------------------------------------- Forge Cloud (platform)
# Models that can read pictures, known by name. The art director sends them a screenshot of the preview.
_VISION = re.compile(
    r"vision|(^|[-_/.:])vl([-_/.:]|$)|gpt-4o|gpt-4\.1|gpt-5|claude|gemini|gemma-?[34]|llama-?4|pixtral|"
    r"mistral-(small|medium)-3|qwen[\d.]*-?vl|qwen3\.5|llava|minicpm-v|internvl|kimi-k2\.[5-9]|kimi-vl|"
    r"glm-4(\.\d+)?v|phi-4-multimodal|grok-4|omni|^mock$", re.I)


def can_see(model: str | None) -> bool:
    return bool(model) and bool(_VISION.search(model))


# Model families that can write long answers, and how long. A one-page site is often 3,000 lines in one answer;
# cut at the server's usual cap (max_output_tokens) its files come in pieces that stop matching. Other models
# keep the cap: a provider refuses a limit above the model's own.
_LONG_OUTPUT = (
    (re.compile(r"(?:^|/)gemini-(?:2\.5|[3-9]|flash|pro)", re.I), 65_536),
    (re.compile(r"(?:^|/)claude-(?:(?:sonnet|opus|haiku)-[4-9]|3-7-sonnet)", re.I), 32_000),
    (re.compile(r"(?:^|/)gpt-(?:5|4\.1)", re.I), 32_768),
)


def long_output(model: str | None) -> int | None:
    """The answer length a model allows when it is longer than the usual cap, else None."""
    return next((n for rx, n in _LONG_OUTPUT if model and rx.search(model)), None)


# How big a model is, judged from its name: the same rules as the app's engine/tier.js. Code mode falls back
# to the biggest models first, because a small model builds a basic-looking app.
_SMALL = re.compile(
    r"\b(nano|mini|lite|tiny|small|haiku|phi|tinyllama|smollm|lightning|flint|ember|nemo|ministral)\b|[-:/_ ](?:0|[1-9]|1[0-4])(?:\.\d+)?b\b|"
    r"\ba\d(?:\.\d)?b\b|flash-lite|:free\b.*\b(7|8|9|12|14)b\b")
_LARGE = re.compile(
    r"\b(pro|opus|sonnet|ultra|max|large|reasoner)\b|gpt-5|gpt-4\.1(?!-(mini|nano))|gpt-4o(?!-mini)|\bo3\b|\bo4\b|deepseek|"
    r"qwen3-coder|qwen3-235b|qwen-?max|gpt-oss-120b|kimi|glm-4\.[5-9]|glm-5|grok|(70|72|90|120|235|405|480)b\b|mistral-large|claude")


def model_tier(*names: str | None) -> str:
    """small | standard | large."""
    s = " ".join(n for n in names if n).lower()
    if s.strip() == "mock":
        return "small"
    if _SMALL.search(s):
        return "small"
    if _LARGE.search(s):
        return "large"
    return "standard"


@dataclass(frozen=True)
class Deployment:
    """One model with one provider key: Forge Cloud counts requests and rests failures per deployment, so a key
    that is out of quota doesn't stop the model's other keys."""
    key: str                  # the model's id + "#" + a short hash of the key's settings (never the key itself)
    kwargs: dict = field(hash=False, compare=False)
    tag: str = ""             # how the admin tells the keys apart: "key ••1234", or the server's host


def deploy_key(model_key: str, kwargs: dict) -> str:
    h = hashlib.sha256(json.dumps(kwargs, sort_keys=True, default=str).encode()).hexdigest()[:12]
    return f"{model_key}#{h}"


def key_tag(kwargs: dict, n: int) -> str:
    k = kwargs.get("api_key") or ""
    if len(k) >= 8 and k != "forge-no-key":
        return "key ••" + k[-4:]
    base = kwargs.get("api_base") or ""
    if base:
        return urlparse(base).netloc or base[:40]
    return f"key {n}"


@dataclass(frozen=True)
class PlatformModel:
    litellm_model: str        # e.g. "openrouter/qwen/qwen3-coder:free"
    max_output: int | None = None
    extra: dict = field(default_factory=dict, hash=False, compare=False)
    id: str = ""              # what the model menu sends back (models from the environment: the LiteLLM name)
    name: str = ""            # shown in the menu
    provider_id: str = ""
    provider_name: str = ""
    # More keys for the same model (each a full set of settings like `extra`): requests are spread across them.
    pool: tuple = field(default=(), hash=False, compare=False)
    rpm: int | None = None    # the provider's limits per key, if the admin set them: requests per minute
    rpd: int | None = None    # and per day (UTC)

    def deployments(self) -> list[Deployment]:
        out, seen = [], set()
        for i, kw in enumerate((self.extra, *self.pool), start=1):
            key = deploy_key(self.key, kw)
            if key not in seen:   # the same key twice counts once
                seen.add(key)
                out.append(Deployment(key, dict(kw), key_tag(kw, i)))
        return out

    @property
    def prefix(self) -> str:
        return self.litellm_model.split("/", 1)[0]

    @property
    def key(self) -> str:
        return self.id or self.litellm_model

    @property
    def vision(self) -> bool:
        return can_see(self.litellm_model) or can_see(self.name)

    @property
    def label(self) -> str:
        if self.litellm_model == "mock":
            return "Forge test model"
        return self.name or self.litellm_model.split("/", 1)[-1]

    @property
    def provider(self) -> str:
        return self.provider_id or self.prefix


# Display names for the LiteLLM prefixes PLATFORM_MODELS uses.
_PREFIX_NAMES = {"hosted_vllm": "Forge GPU server", "mock": "Forge", "together_ai": "Together AI"}


def provider_display(prefix: str) -> str:
    if prefix in _PREFIX_NAMES:
        return _PREFIX_NAMES[prefix]
    p = next((x for x in ALL if x.litellm == prefix), None)
    return p.name if p else prefix


def platform_models() -> list[PlatformModel]:
    """Forge Cloud models in fallback order: the admin console's, or else the server environment's."""
    from .platform import admin_models   # imported here: platform.py imports this module
    return admin_models() or env_platform_models()


def env_platform_models() -> list[PlatformModel]:
    """PLATFORM_MODELS in fallback order, with their keys from the server's settings."""
    s = get_settings()
    out = []
    for raw in s.platform_models.split(","):
        raw = raw.strip()
        if not raw:
            continue
        name, _, cap = raw.partition("@")
        prefix = name.split("/", 1)[0]
        # Several keys (or vLLM servers), comma-separated in their setting: requests are spread across them.
        keys = _split({"openrouter": s.openrouter_api_key, "groq": s.groq_api_key, "gemini": s.gemini_api_key,
                       "hosted_vllm": s.vllm_api_key}.get(prefix, ""))
        if prefix == "hosted_vllm":
            bases = _split(s.vllm_base_url) or [""]
            keys = keys or ["forge-no-key"]
            kwargs = [{k: v for k, v in (("api_key", keys[min(i, len(keys) - 1)]), ("api_base", b)) if v}
                      for i, b in enumerate(bases)]
        else:
            kwargs = [{"api_key": k} for k in keys] or [{}]
        litellm_model = name.strip()
        out.append(PlatformModel(litellm_model, int(cap) if cap.strip().isdigit() else None, kwargs[0],
                                 id=litellm_model, provider_name=provider_display(prefix), pool=tuple(kwargs[1:])))
    return out


def _split(value: str) -> list[str]:
    return [v.strip() for v in (value or "").split(",") if v.strip()]


def platform_notice(models: list[PlatformModel]) -> str:
    if any(m.prefix in ("gemini", "vertex_ai") for m in models):
        return "Forge Cloud may use Google's Gemini free tier, where prompts may be used to improve Google's products. Use test data only."
    return ""
