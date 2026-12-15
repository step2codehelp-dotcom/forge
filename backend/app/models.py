"""Database tables (plan section 13)."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    JSON, BigInteger, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid, false,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

JSONType = JSON().with_variant(JSONB(), "postgresql")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    plan: Mapped[str] = mapped_column(String(32), default="free")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    role: Mapped[str] = mapped_column(String(16), default="user", server_default="user")   # user | admin
    disabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Forge Cloud limits for this person. None = use the default from the admin console.
    limit_prompts_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    limit_tokens_day: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    limit_tokens_month: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    limit_streams: Mapped[int | None] = mapped_column(Integer, nullable=True)
    limit_cost_day: Mapped[float | None] = mapped_column(Float, nullable=True)   # estimated US dollars a day
    # Set when the admin gives this person a temporary password: the app asks for a new one at sign-in.
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    template: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source: Mapped[str] = mapped_column(String(16), default="new")  # new | imported
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_projects_user_updated", "user_id", "updated_at"),)


class Chat(Base):
    __tablename__ = "chats"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), default="New chat")
    mode: Mapped[str] = mapped_column(String(16), default="agent")  # agent | code
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_chats_user_updated", "user_id", "updated_at"),)


class FileBlob(Base):
    """Each file content is stored once; versions point at it by its SHA-256."""
    __tablename__ = "file_blobs"
    sha256: Mapped[str] = mapped_column(String(64), primary_key=True)
    content: Mapped[str] = mapped_column(Text)
    size: Mapped[int] = mapped_column(Integer)


class AgentRun(Base):
    __tablename__ = "agent_runs"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    chat_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("chats.id", ondelete="SET NULL"), nullable=True)
    goal: Mapped[str] = mapped_column(Text, default="")
    plan: Mapped[list] = mapped_column(JSONType, default=list)
    status: Mapped[str] = mapped_column(String(16), default="planning")
    paused_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resets_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    current_step: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_agent_runs_user_updated", "user_id", "updated_at"),)


class ProjectVersion(Base):
    __tablename__ = "project_versions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    version_no: Mapped[int] = mapped_column(Integer)
    run_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("agent_runs.id", ondelete="SET NULL"), nullable=True)
    message_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    file_count: Mapped[int] = mapped_column(Integer, default=0)
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("project_id", "version_no", name="uq_project_version"),)


class VersionFile(Base):
    """The files in one version: path -> blob. Replaces a JSON manifest so unused blobs are easy to find."""
    __tablename__ = "version_files"
    version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("project_versions.id", ondelete="CASCADE"), primary_key=True)
    path: Mapped[str] = mapped_column(String(300), primary_key=True)
    sha256: Mapped[str] = mapped_column(ForeignKey("file_blobs.sha256"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    chat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"))
    seq: Mapped[int] = mapped_column(Integer, default=0)
    role: Mapped[str] = mapped_column(String(16))
    content: Mapped[str] = mapped_column(Text, default="")
    model: Mapped[str | None] = mapped_column(String(128), nullable=True)
    version_ref: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("project_versions.id", ondelete="SET NULL"), nullable=True)
    meta: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_messages_chat_seq", "chat_id", "seq"),)


class RunStep(Base):
    __tablename__ = "run_steps"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("agent_runs.id", ondelete="CASCADE"))
    idx: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(String(16), default="todo")
    provider: Mapped[str | None] = mapped_column(String(64), nullable=True)
    model: Mapped[str | None] = mapped_column(String(128), nullable=True)
    files_changed: Mapped[list] = mapped_column(JSONType, default=list)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    __table_args__ = (UniqueConstraint("run_id", "idx", name="uq_run_step"),)


class ApiKey(Base):
    __tablename__ = "api_keys"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    provider: Mapped[str] = mapped_column(String(64), primary_key=True)
    ciphertext: Mapped[str] = mapped_column(Text)
    last4: Mapped[str] = mapped_column(String(4))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Usage(Base):
    __tablename__ = "usage"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    mode: Mapped[str] = mapped_column(String(16))  # platform | byok | mock
    provider: Mapped[str] = mapped_column(String(64))
    model: Mapped[str] = mapped_column(String(128))
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # A long document (Agent) or a build (Code) takes several answers and counts as one prompt: every answer has
    # its id, and the later ones are extra_part (their tokens and cost count, not as a prompt).
    doc_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    extra_part: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Work on a chat or project shared with a team counts for that team too (the admin's Teams page). No foreign
    # key: a deleted team's usage stays in the person's history.
    team_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    __table_args__ = (Index("ix_usage_user_created", "user_id", "created_at"),
                      Index("ix_usage_team_created", "team_id", "created_at"))


# ---------------------------------------------------------------- admin console
class PlatformKey(Base):
    """Provider keys the admin added for Forge Cloud (everyone uses them). Encrypted like users' keys."""
    __tablename__ = "platform_keys"
    provider: Mapped[str] = mapped_column(String(64), primary_key=True)
    ciphertext: Mapped[str] = mapped_column(Text)
    last4: Mapped[str] = mapped_column(String(4), default="")
    status: Mapped[str] = mapped_column(String(16), default="untested")   # untested | ok | failed
    status_detail: Mapped[str] = mapped_column(String(300), default="")
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PlatformExtraKey(Base):
    """More keys for a Forge Cloud provider (the first is in platform_keys). Each key has its own quota,
    so Forge Cloud spreads requests across them. Same fields as the first key, encrypted the same way."""
    __tablename__ = "platform_extra_keys"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    provider: Mapped[str] = mapped_column(String(64), index=True)
    ciphertext: Mapped[str] = mapped_column(Text)
    last4: Mapped[str] = mapped_column(String(4), default="")
    status: Mapped[str] = mapped_column(String(16), default="untested")   # untested | ok | failed
    status_detail: Mapped[str] = mapped_column(String(300), default="")
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PlatformModelRow(Base):
    """A model the admin turned on for Forge Cloud, in menu and fallback order."""
    __tablename__ = "platform_models"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    provider: Mapped[str] = mapped_column(String(64))
    model: Mapped[str] = mapped_column(String(200))
    label: Mapped[str] = mapped_column(String(200), default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    max_output: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The provider's limits for each key (free tiers have them): Forge spreads requests across keys and
    # models before a key reaches them, instead of waiting for the provider to refuse. Empty = no limit.
    rpm: Mapped[int | None] = mapped_column(Integer, nullable=True)   # requests per minute, per key
    rpd: Mapped[int | None] = mapped_column(Integer, nullable=True)   # requests per day (UTC), per key
    price_in: Mapped[float | None] = mapped_column(Float, nullable=True)    # US dollars per million tokens;
    price_out: Mapped[float | None] = mapped_column(Float, nullable=True)   # empty = the default price
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("provider", "model", name="uq_platform_models_provider_model"),)


class AppSetting(Base):
    """Settings the admin changes at run time (sign-up, limits, maintenance ...). One row per setting."""
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[object] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PasswordRequest(Base):
    """'Forgot password' from the sign-in screen. The admin answers it with a temporary password."""
    __tablename__ = "password_requests"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), index=True)
    # The matching account when the request was made; None when no account has this email.
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    note: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(16), default="open")   # open | done | dismissed
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    handled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    handled_by: Mapped[str] = mapped_column(String(320), default="")
    __table_args__ = (Index("ix_password_requests_status_created", "status", "created_at"),)


class AuditEntry(Base):
    """What an admin changed, and when. Never holds secret values."""
    __tablename__ = "audit_log"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    actor_email: Mapped[str] = mapped_column(String(320), default="")
    action: Mapped[str] = mapped_column(String(64))
    target: Mapped[str] = mapped_column(String(320), default="")
    detail: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_audit_log_created", "created_at"),)


class GuardrailEvent(Base):
    """What a guardrail did, for the Guardrails page. Never what people wrote: which guardrail, what it did, and a
    short kind such as "email" or "malware"."""
    __tablename__ = "guardrail_events"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    purpose: Mapped[str] = mapped_column(String(8), default="agent")   # agent | code
    rule: Mapped[str] = mapped_column(String(24))
    action: Mapped[str] = mapped_column(String(8))                     # block | hide | warn
    detail: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class Feedback(Base):
    """A thumbs up or down on one AI answer, for the admin's Feedback page. Never what anyone wrote: only the
    rating, a short reason, which model answered and in which mode."""
    __tablename__ = "feedback"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    message_id: Mapped[uuid.UUID] = mapped_column(Uuid)   # no link: the rating stays when the chat is deleted
    mode: Mapped[str] = mapped_column(String(8))           # agent | code
    source: Mapped[str] = mapped_column(String(8))         # platform | byok | local | mock
    model: Mapped[str] = mapped_column(String(120), default="")
    rating: Mapped[str] = mapped_column(String(4))         # up | down
    reason: Mapped[str | None] = mapped_column(String(12), nullable=True)   # wrong | short | format | slow
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("user_id", "message_id", name="uq_feedback_user_message"),)


class Share(Base):
    """View-only access to one chat (with its project) for one email address. The owner gives it; the person sees it
    under "Shared with me" when they sign in with that email, even if they sign up later."""
    __tablename__ = "shares"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    chat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    email: Mapped[str] = mapped_column(String(320), index=True)   # lower case
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("chat_id", "email", name="uq_shares_chat_email"),)


class Team(Base):
    """A group people make themselves (a class, a small business). Its admin invites others with a code; chats and
    projects stay private until their owner shares them with the team."""
    __tablename__ = "teams"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(80))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    invite_code: Mapped[str] = mapped_column(String(16), unique=True)
    join_role: Mapped[str] = mapped_column(String(8), default="edit", server_default="edit")   # what joining gives
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # Estimated US dollars a day of Forge Cloud on the team's shared work (UTC); None = no limit. Set by a site admin.
    limit_cost_day: Mapped[float | None] = mapped_column(Float, nullable=True)


class TeamMember(Base):
    __tablename__ = "team_members"
    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(8))   # admin | edit | view
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TeamChat(Base):
    """A chat (with its project) its owner shared with a team."""
    __tablename__ = "team_chats"
    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    chat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), primary_key=True, index=True)
    shared_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    shared_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChatLock(Base):
    """Who is changing a team's chat or project with AI right now: one change at a time. It runs out unless the
    person's app keeps renewing it, so a closed tab never blocks the others for long."""
    __tablename__ = "chat_locks"
    chat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    until: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    note: Mapped[str] = mapped_column(String(200), default="")


class ErrorReport(Base):
    """An error from the server, the website or the Windows app, for the admin console's error log.
    The same error is one row with a count. Masked before it is stored: no prompts, keys, tokens or emails."""
    __tablename__ = "error_reports"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    fingerprint: Mapped[str] = mapped_column(String(40), unique=True)
    source: Mapped[str] = mapped_column(String(16))           # server | web | desktop
    kind: Mapped[str] = mapped_column(String(120))            # TypeError, OperationalError ...
    message: Mapped[str] = mapped_column(String(1000), default="")
    stack: Mapped[str] = mapped_column(Text, default="")
    where: Mapped[str] = mapped_column("location", String(300), default="")   # route or page
    release: Mapped[str] = mapped_column(String(64), default="")
    count: Mapped[int] = mapped_column(Integer, default=1)
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (Index("ix_error_reports_last_seen", "last_seen"),)


class Notification(Base):
    """One line in someone's bell: shared with you or your team, someone joined your team, your role changed, you were
    removed, a team was deleted. Names and titles are copied in, so the line still reads after a rename."""
    __tablename__ = "notifications"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))   # shared | team_shared | joined | role | removed | team_deleted
    actor: Mapped[str] = mapped_column(String(320), default="", server_default="")   # who did it (their email)
    chat_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), nullable=True)
    team_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), default="", server_default="")
    mode: Mapped[str] = mapped_column(String(8), default="", server_default="")
    team_name: Mapped[str] = mapped_column(String(80), default="", server_default="")
    role: Mapped[str] = mapped_column(String(8), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    __table_args__ = (Index("ix_notifications_user_created", "user_id", "created_at"),)


# ---------------------------------------------------------------- limits shared by every copy of the server
# With more than one server instance, each request can land on any of them: the Forge Cloud queue, each
# person's running answers, resting models and the sign-in limits live here so all copies see the same.
# Times are Unix seconds (floats): simple to compare on SQLite and Postgres alike.
class AiStart(Base):
    """A Forge Cloud request that started: kind "gate" (all of Forge Cloud) or a model key's id."""
    __tablename__ = "ai_starts"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    kind: Mapped[str] = mapped_column(String(300))
    at: Mapped[float] = mapped_column(Float)
    __table_args__ = (Index("ix_ai_starts_kind_at", "kind", "at"),)


class AiLine(Base):
    """A request waiting in the Forge Cloud queue. One that stops checking in (its server went away) drops out."""
    __tablename__ = "ai_line"
    ticket: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    created_at: Mapped[float] = mapped_column(Float, index=True)
    seen_at: Mapped[float] = mapped_column(Float)


class AiStream(Base):
    """An answer streaming now. Its server checks in every 30 seconds, so a crashed server's rows expire."""
    __tablename__ = "ai_streams"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    instance: Mapped[str] = mapped_column(String(80), index=True)
    started_at: Mapped[float] = mapped_column(Float)
    seen_at: Mapped[float] = mapped_column(Float)


class AiRest(Base):
    """A Forge Cloud model key resting after it failed, and how many times in a row it failed."""
    __tablename__ = "ai_rests"
    key: Mapped[str] = mapped_column(String(300), primary_key=True)
    until: Mapped[float] = mapped_column(Float, default=0.0)
    code: Mapped[str] = mapped_column(String(32), default="")
    strikes: Mapped[int] = mapped_column(Integer, default=0)
    last_at: Mapped[float] = mapped_column(Float, default=0.0)


class RateHit(Base):
    """One counted attempt for a rate limit (failed sign-ins, password reset requests)."""
    __tablename__ = "rate_hits"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    key: Mapped[str] = mapped_column(String(400))
    at: Mapped[float] = mapped_column(Float)
    __table_args__ = (Index("ix_rate_hits_key_at", "key", "at"),)


class McpServer(Base):
    """An online MCP server a person connected (Agent mode's tools). The token is encrypted like provider keys and
    never sent back; the tool list is kept so the app can tell the model what it may use."""
    __tablename__ = "mcp_servers"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    slug: Mapped[str] = mapped_column(String(40))          # how the model names it: "github"
    url: Mapped[str] = mapped_column(Text)
    ciphertext: Mapped[str] = mapped_column(Text, default="")   # {"token", "header"}, or "" for none
    last4: Mapped[str] = mapped_column(String(4), default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    tools: Mapped[list] = mapped_column(JSONType, default=list)
    allowed: Mapped[list] = mapped_column(JSONType, default=list)   # tools the person always allows
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
