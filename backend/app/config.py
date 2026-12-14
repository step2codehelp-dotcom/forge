"""Settings, read from environment variables (or a local .env file)."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: str = "development"  # "production" on Render
    database_url: str = "sqlite:///./forge.db"
    # Optional: Neon's direct (non-pooled) URL, used only for migrations.
    migration_database_url: str = ""
    jwt_secret: str = DEV_SECRET
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Local development only: run_dev.py creates this account if it doesn't exist. Not used on Render.
    demo_email: str = ""
    demo_password: str = ""

    # ---------------------------------------------------------------- Admin console
    # The admin account is never registered: the server creates it on start from these two settings.
    # After that the password is changed in the admin console. Forgot it? Set a new ADMIN_PASSWORD and
    # ADMIN_PASSWORD_RESET=1, restart once, then remove ADMIN_PASSWORD_RESET.
    admin_email: str = ""
    admin_password: str = ""
    admin_password_reset: bool = False
    # Who may create an account until the admin changes it in the console:
    # "open" (anyone) or "invite" (only the admin creates accounts; the self-host default).
    signup_mode: str = "open"

    # Mock AI: fake streamed answers so the app and load tests work without a provider.
    mock_ai: bool = False
    mock_ai_tokens: int = 400
    mock_ai_delay_ms: int = 20

    # Limits (plan section 15)
    max_file_bytes: int = 500_000
    max_project_bytes: int = 5_000_000
    max_project_files: int = 500
    max_message_bytes: int = 600_000
    max_request_bytes: int = 8_000_000
    versions_kept: int = 10

    # ---------------------------------------------------------------- AI gateway (Phase 2)
    # Secret used to encrypt users' provider keys. Comma-separated to rotate: the first encrypts,
    # all of them decrypt. Required in production.
    encryption_key: str = ""
    # Forge Cloud models in fallback order, as LiteLLM names, comma-separated. "@N" after a name
    # caps its output tokens, e.g. "openrouter/qwen/qwen3-coder:free,groq/llama-3.3-70b-versatile@4000".
    platform_models: str = ""
    openrouter_api_key: str = ""
    groq_api_key: str = ""
    gemini_api_key: str = ""
    vllm_base_url: str = ""   # our own GPU server (vLLM), e.g. through Cloudflare Tunnel
    vllm_api_key: str = ""
    daily_quota: int = 20             # Forge Cloud prompts per user per day (UTC)
    platform_rpm: int = 15            # Forge Cloud requests per minute, all users together
    queue_max_wait_s: int = 120       # longest wait in the Forge Cloud queue
    # Where the Forge Cloud queue, running answers, resting models and sign-in limits live. "database" lets
    # several copies of the server (Render instances behind its load balancer) share them; "memory" is for
    # one copy. "auto": the database on Postgres, memory on SQLite.
    shared_state: str = "auto"
    max_output_tokens: int = 16_000
    long_output_tokens: int = 65_536  # the most for models that can write long answers (registry.long_output)
    max_streams_per_user: int = 2     # answers streaming at the same time per user
    max_input_chars: int = 600_000    # total characters sent to a model in one request
    ai_timeout_s: int = 300           # longest silence from a provider before giving up (thinking models can take minutes)
    keepalive_s: float = 15.0         # while the model is silent, the app hears from the server this often
    # Allow "My key" base URLs on private networks (localhost, 10.x, 192.168.x ...).
    # Default: allowed in development, refused in production (set to 1 for self-hosting).
    allow_private_urls: bool | None = None
    # Load LiteLLM in the background at start-up (it takes several seconds of CPU).
    gateway_preload: bool = True

    # ---------------------------------------------------------------- Forgot password and the database page
    # Shown on the "Forgot password" screen, and where new requests are emailed (when RESEND_API_KEY is set).
    support_email: str = ""
    # Resend (resend.com) API key for that notification email. Empty = requests only appear in the admin console.
    resend_api_key: str = ""
    # Sender address. Resend's test sender works without a domain, but only to the Resend account's own address.
    notify_from: str = "Forge <onboarding@resend.dev>"
    # The database plan's storage limit in MB, for the usage meter and the 80% warning. 0 = Neon free (1 GB)
    # on Neon, no limit elsewhere.
    db_size_limit_mb: int = 0

    # ---------------------------------------------------------------- Error reports (Phase 6)
    # Sentry project DSN. Empty = no error reports are sent anywhere.
    sentry_dsn: str = ""
    sentry_traces_rate: float = 0.0   # share of requests to time (0 to 1); 0 = errors only

    # ---------------------------------------------------------------- Grafana (/api/metrics)
    # A token Grafana sends to read /api/metrics. Optional: the admin console (Monitoring) can make one instead.
    metrics_token: str = ""

    # ---------------------------------------------------------------- Web search (Phase 3)
    # Set one of these to turn on the Sources tab. SearXNG is free and self-hosted.
    searxng_url: str = ""
    tavily_api_key: str = ""
    exa_api_key: str = ""
    serper_api_key: str = ""
    search_timeout_s: float = 12.0

    # ---------------------------------------------------------------- Agent mode live apps (A2UI)
    # Real places come from OpenStreetMap (no key). Its public servers ask for light use and an identifying
    # User-Agent; a busy deployment should point these at its own copies or a paid provider.
    osm_tools: bool = True
    nominatim_url: str = "https://nominatim.openstreetmap.org"
    # Overpass servers to try in turn (comma-separated); when none answers, Nominatim's own search is used.
    overpass_url: str = "https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter"
    tools_user_agent: str = "Forge/1.0 (+https://github.com/step2codehelp-dotcom/forge)"
    tools_timeout_s: float = 20.0
    # Films now in cinemas come from TMDB with a free key (v3 key or v4 read token).
    tmdb_api_key: str = ""
    tmdb_url: str = "https://api.themoviedb.org"

    # ---------------------------------------------------------------- Agent mode: Google Forms and Sheets
    # A Google Cloud "OAuth client ID" (Web application). With it, Agent mode's forms and spreadsheets get
    # "Create in Google": the person signs in with Google in their browser and the file is made in their own
    # Drive (scope drive.file: only files Forge makes). The ID is public, not a secret. Empty: Forge offers
    # the no-setup way instead (an Apps Script for forms, an Excel file to import for sheets).
    google_client_id: str = ""

    # ---------------------------------------------------------------- Paper mode references
    # References come from Semantic Scholar (free; a key raises its rate limit) with OpenAlex as the fallback.
    papers_enabled: bool = True
    semantic_scholar_api_key: str = ""
    # OpenAlex asks API users for a contact address (its "polite pool"); optional, the admin's choice.
    openalex_mailto: str = ""
    # The paper as a real venue-format PDF: forge-tex (tex/ in this repo, a separate Render service) compiles
    # the LaTeX with Tectonic. Empty TEX_URL = the button says it isn't set up (Open in Overleaf still works).
    tex_url: str = ""
    tex_token: str = ""          # the same value as forge-tex's TEX_TOKEN (render.yaml copies it)
    tex_timeout_s: float = 240.0  # forge-tex sleeps on the free plan: waking it and compiling can take minutes
    tex_per_hour: int = 20        # compiles per person per hour

    # Password hashing: kept small so 512 MB servers survive many logins at once.
    argon2_memory_kib: int = 19_456  # 19 MiB (OWASP minimum recommendation)
    argon2_time_cost: int = 2
    argon2_parallelism: int = 1
    max_parallel_hashes: int = 4

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @staticmethod
    def to_sqlalchemy(url: str) -> str:
        """Accept Neon/Render style URLs and point them at the psycopg 3 driver."""
        url = url.strip()
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url

    @property
    def sqlalchemy_url(self) -> str:
        return self.to_sqlalchemy(self.database_url)

    @property
    def is_sqlite(self) -> bool:
        return self.sqlalchemy_url.startswith("sqlite")

    @property
    def uses_shared_state(self) -> bool:
        """Limits live in the database, so several copies of the server share them (see shared_state)."""
        mode = (self.shared_state or "auto").strip().lower()
        return mode in ("database", "db", "shared") or (mode == "auto" and not self.is_sqlite)

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def private_urls_allowed(self) -> bool:
        return (not self.is_production) if self.allow_private_urls is None else self.allow_private_urls

    def check_production(self) -> None:
        if not self.is_production:
            return
        if self.jwt_secret == DEV_SECRET:
            raise RuntimeError("JWT_SECRET must be set in production.")
        if not self.encryption_key.strip():
            raise RuntimeError("ENCRYPTION_KEY must be set in production (it protects users' provider keys).")
        if self.admin_email.strip() and len(self.admin_password) < 12:
            raise RuntimeError("ADMIN_PASSWORD must be at least 12 characters in production.")
        if self.signup_mode not in ("open", "invite"):
            raise RuntimeError('SIGNUP_MODE must be "open" or "invite".')


@lru_cache
def get_settings() -> Settings:
    return Settings()
