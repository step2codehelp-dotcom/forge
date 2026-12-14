"""Request and response shapes."""
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints


# ---------------------------------------------------------------- auth
class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class RefreshIn(BaseModel):
    refresh_token: str = Field(min_length=10, max_length=200)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    plan: str
    role: str = "user"
    created_at: datetime
    must_change_password: bool = False   # signed in with a temporary password from the admin
    quota: dict | None = None   # Forge Cloud prompts today (only on /api/me)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPassword(BaseModel):
    email: EmailStr
    note: str = Field(default="", max_length=500)


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


# ---------------------------------------------------------------- chats
Mode = Literal["agent", "code"]


class ChatIn(BaseModel):
    id: uuid.UUID | None = None
    title: str = Field(default="New chat", max_length=200)
    mode: Mode = "agent"
    project_id: uuid.UUID | None = None


class ChatPatch(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    mode: Mode | None = None


class ChatOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    title: str
    mode: str
    project_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    changed_at: datetime | None = None   # in the list: the newest change to the chat or its project
    role: Literal["owner", "edit", "view"] = "owner"   # yours, or a team's chat you can change or only read
    owner: str | None = None                          # the owner's email, when it isn't you
    teams: list[uuid.UUID] = Field(default_factory=list)   # your teams it is shared with


class MessageIn(BaseModel):
    id: uuid.UUID | None = None
    seq: int = Field(default=0, ge=0, le=1_000_000)
    role: Literal["user", "ai", "assistant", "system"]
    content: str = ""
    model: str | None = Field(default=None, max_length=128)
    version_ref: uuid.UUID | None = None
    meta: dict[str, Any] = Field(default_factory=dict)


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    chat_id: uuid.UUID
    seq: int
    role: str
    content: str
    model: str | None
    version_ref: uuid.UUID | None
    meta: dict[str, Any]
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------- projects
class ProjectIn(BaseModel):
    id: uuid.UUID | None = None
    name: str = Field(default="Untitled project", max_length=200)
    template: str | None = Field(default=None, max_length=64)
    source: Literal["new", "imported"] = "new"


class ProjectPatch(BaseModel):
    name: str | None = Field(default=None, max_length=200)


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    template: str | None
    source: str
    created_at: datetime
    updated_at: datetime


class VersionIn(BaseModel):
    files: dict[str, str] = Field(default_factory=dict, description="Changed or new files: path -> content")
    deleted: list[str] = Field(default_factory=list)
    replace: bool = Field(default=False, description="True: these files are the whole project")
    message_id: uuid.UUID | None = None
    run_id: uuid.UUID | None = None


class VersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    version_no: int
    file_count: int
    size: int
    message_id: uuid.UUID | None
    run_id: uuid.UUID | None
    created_at: datetime


class SaveVersionOut(BaseModel):
    created: bool
    version: VersionOut | None


class FilesOut(BaseModel):
    version_no: int
    files: dict[str, str]


# ---------------------------------------------------------------- AI
# A screenshot of the app preview for the art director: a JPEG, PNG or WebP data URL (about 2 MB at most).
Picture = Annotated[str, StringConstraints(max_length=2_800_000, pattern=r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")]


class ChatMessage(BaseModel):
    role: Literal["user", "assistant", "system"]
    content: str
    images: list[Picture] = Field(default_factory=list, max_length=2)   # only read with purpose "look"


class KeyModelIn(BaseModel):
    provider: str = Field(max_length=64)
    model: str = Field(max_length=128)


class StreamIn(BaseModel):
    mode: Literal["platform", "byok", "mock"] = "platform"
    provider: str | None = Field(default=None, max_length=64)   # "My key": which saved key to use
    model: str = Field(default="auto", max_length=128)
    # My key: the person's other models, tried in this order when the chosen one is out of quota or not answering.
    fallbacks: list[KeyModelIn] = Field(default_factory=list, max_length=8)
    messages: list[ChatMessage] = Field(min_length=1, max_length=200)
    purpose: Literal["agent", "code", "look", "paper"] | None = None   # look: the art director; paper: Paper mode
    run_id: uuid.UUID | None = None
    step: int | None = None
    doc_id: uuid.UUID | None = None   # the long document or the build this answer belongs to (one prompt for all of it)
    chat_id: uuid.UUID | None = None  # a team's chat: the answer counts for the team on the admin's Teams page
    request: str | None = Field(default=None, max_length=20000)   # the person's own words, for the guardrails


class KeyIn(BaseModel):
    # Field names come from the provider's form (api_key, api_base, api_version, aws_region_name ...).
    # Leave a secret field empty to keep the value saved before.
    values: dict[str, str] = Field(max_length=8)


class KeyOut(BaseModel):
    provider: str
    last4: str
    created_at: datetime
    values: dict[str, str]   # the non-secret fields only (URLs, regions); secrets never leave the server
