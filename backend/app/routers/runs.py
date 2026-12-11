"""Agent runs: a goal, a plan of steps, and each step's progress. Used to resume a run later,
on another device, or after the page was closed in the middle of a step."""
import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..access import chat_for, project_for, team_role
from ..db import get_db
from ..deps import get_current_user
from ..models import AgentRun, RunStep, User, utcnow

router = APIRouter(prefix="/api/runs", tags=["runs"])

RunStatus = Literal["planning", "running", "paused", "done", "failed", "cancelled"]
StepStatus = Literal["todo", "running", "done", "failed", "skipped"]
MAX_STEPS = 30


class RunIn(BaseModel):
    id: uuid.UUID | None = None
    chat_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    goal: str = Field(default="", max_length=20_000)
    plan: list[str] = Field(default_factory=list, max_length=MAX_STEPS)


class RunPatch(BaseModel):
    status: RunStatus | None = None
    paused_reason: str | None = Field(default=None, max_length=64)
    resets_at: datetime | None = None
    current_step: int | None = Field(default=None, ge=0, le=MAX_STEPS)
    plan: list[str] | None = Field(default=None, max_length=MAX_STEPS)   # only while planning


class StepPatch(BaseModel):
    status: StepStatus | None = None
    provider: str | None = Field(default=None, max_length=64)
    model: str | None = Field(default=None, max_length=128)
    files_changed: list[str] | None = Field(default=None, max_length=500)
    tokens_in: int | None = Field(default=None, ge=0)
    tokens_out: int | None = Field(default=None, ge=0)
    error: str | None = Field(default=None, max_length=4000)


class StepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    idx: int
    title: str
    status: str
    provider: str | None
    model: str | None
    files_changed: list[str]
    tokens_in: int
    tokens_out: int
    error: str | None
    started_at: datetime | None
    finished_at: datetime | None


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    chat_id: uuid.UUID | None
    project_id: uuid.UUID | None
    goal: str
    status: str
    paused_reason: str | None
    resets_at: datetime | None
    current_step: int
    created_at: datetime
    updated_at: datetime
    steps: list[StepOut] = Field(default_factory=list)


def _title(t: str) -> str:
    return " ".join(str(t).split())[:300] or "Step"


def _out(db: Session, run: AgentRun) -> RunOut:
    steps = db.scalars(select(RunStep).where(RunStep.run_id == run.id).order_by(RunStep.idx)).all()
    out = RunOut.model_validate(run)
    out.steps = [StepOut.model_validate(s) for s in steps]
    return out


def _own(db: Session, user: User, run_id: uuid.UUID) -> AgentRun:
    """Your run, or a run on a team's chat you can change (a teammate approves or continues a plan)."""
    run = db.get(AgentRun, run_id)
    if run is None or (run.user_id != user.id and (run.chat_id is None or team_role(db, user.id, run.chat_id) != "edit")):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found.")
    return run


def _set_plan(db: Session, run: AgentRun, plan: list[str]) -> None:
    db.execute(delete(RunStep).where(RunStep.run_id == run.id))
    titles = [_title(t) for t in plan]
    run.plan = titles
    for i, t in enumerate(titles):
        db.add(RunStep(run_id=run.id, idx=i, title=t))


@router.post("", response_model=RunOut, status_code=status.HTTP_201_CREATED)
def create_run(body: RunIn, response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.id is not None:
        existing = db.get(AgentRun, body.id)
        if existing is not None:
            _own(db, user, existing.id)
            response.status_code = status.HTTP_200_OK
            return _out(db, existing)
    # Your own chat and project, or a team's that you can change.
    if body.chat_id is not None:
        chat_for(db, user, body.chat_id, "edit")
    if body.project_id is not None:
        project_for(db, user, body.project_id, "edit")
    run = AgentRun(id=body.id or uuid.uuid4(), user_id=user.id, chat_id=body.chat_id, project_id=body.project_id,
                   goal=body.goal, status="planning")
    db.add(run)
    db.flush()
    _set_plan(db, run, body.plan)
    db.commit()
    return _out(db, run)


@router.get("", response_model=list[RunOut])
def list_runs(chat_id: uuid.UUID | None = None, status_is: RunStatus | None = None,
              user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = select(AgentRun).where(AgentRun.user_id == user.id)
    if chat_id is not None:
        q = q.where(AgentRun.chat_id == chat_id)
    if status_is is not None:
        q = q.where(AgentRun.status == status_is)
    runs = db.scalars(q.order_by(AgentRun.updated_at.desc()).limit(50)).all()
    return [_out(db, r) for r in runs]


@router.get("/{run_id}", response_model=RunOut)
def read_run(run_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _out(db, _own(db, user, run_id))


@router.patch("/{run_id}", response_model=RunOut)
def update_run(run_id: uuid.UUID, body: RunPatch, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    run = _own(db, user, run_id)
    if body.plan is not None:
        if run.status != "planning":
            raise HTTPException(status.HTTP_409_CONFLICT, "The plan can only change before the run starts.")
        _set_plan(db, run, body.plan)
    if body.status is not None:
        run.status = body.status
        if body.status != "paused":
            run.paused_reason = None
            run.resets_at = None
    if body.status == "paused" or (body.status is None and run.status == "paused"):
        if body.paused_reason is not None:
            run.paused_reason = body.paused_reason
        if body.resets_at is not None:
            run.resets_at = body.resets_at
    if body.current_step is not None:
        run.current_step = body.current_step
    run.updated_at = utcnow()
    db.commit()
    return _out(db, run)


@router.patch("/{run_id}/steps/{idx}", response_model=StepOut)
def update_step(run_id: uuid.UUID, idx: int, body: StepPatch, user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    run = _own(db, user, run_id)
    step = db.scalar(select(RunStep).where(RunStep.run_id == run.id, RunStep.idx == idx))
    if step is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Step not found.")
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(step, k, v)
    if body.status == "running":
        step.started_at = utcnow()
        step.finished_at = None
        step.error = body.error
    elif body.status in ("done", "failed", "skipped"):
        step.finished_at = utcnow()
    elif body.status == "todo":
        step.started_at = None
        step.finished_at = None
    run.updated_at = utcnow()
    db.commit()
    return StepOut.model_validate(step)
