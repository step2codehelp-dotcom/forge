"""Project versions: files are stored once (by SHA-256) and each version lists path -> blob."""
import hashlib
import uuid

from fastapi import HTTPException, status
from sqlalchemy import delete, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import get_settings
from .models import AgentRun, Chat, FileBlob, Message, Project, ProjectVersion, RunStep, VersionFile, utcnow

settings = get_settings()


def clean_path(raw: str) -> str:
    path = raw.strip().replace("\\", "/")
    parts = path.split("/")
    bad = (
        not path or len(path) > 300 or path.startswith("/") or ":" in parts[0]
        or any(p in ("", ".", "..") for p in parts)
        or any(ord(ch) < 32 for ch in path)
    )
    if bad:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Not a valid file path: {raw[:80]!r}")
    return path


def latest_version(db: Session, project_id: uuid.UUID) -> ProjectVersion | None:
    return db.scalar(select(ProjectVersion).where(ProjectVersion.project_id == project_id)
                     .order_by(ProjectVersion.version_no.desc()).limit(1))


def get_version(db: Session, project_id: uuid.UUID, version_no: int) -> ProjectVersion | None:
    return db.scalar(select(ProjectVersion).where(ProjectVersion.project_id == project_id,
                                                  ProjectVersion.version_no == version_no))


def version_manifest(db: Session, version: ProjectVersion | None) -> dict[str, str]:
    if version is None:
        return {}
    rows = db.execute(select(VersionFile.path, VersionFile.sha256)
                      .where(VersionFile.version_id == version.id).order_by(VersionFile.position)).all()
    return {r.path: r.sha256 for r in rows}


def version_contents(db: Session, version: ProjectVersion | None) -> dict[str, str]:
    if version is None:
        return {}
    rows = db.execute(select(VersionFile.path, FileBlob.content)
                      .join(FileBlob, FileBlob.sha256 == VersionFile.sha256)
                      .where(VersionFile.version_id == version.id).order_by(VersionFile.position)).all()
    return {r.path: r.content for r in rows}


def _put_blobs(db: Session, files: dict[str, str]) -> dict[str, str]:
    """Store the contents of `files` in one statement (one database round trip). Returns path -> sha256."""
    shas: dict[str, str] = {}
    rows: dict[str, dict] = {}
    for path, content in files.items():
        data = content.encode("utf-8")
        sha = hashlib.sha256(data).hexdigest()
        shas[path] = sha
        rows[sha] = {"sha256": sha, "content": content, "size": len(data)}
    if rows:
        ins = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
        db.execute(ins(FileBlob).values(list(rows.values())).on_conflict_do_nothing(index_elements=["sha256"]))
    return shas


def gc_blobs(db: Session, candidates: set[str]) -> None:
    """Delete blobs from `candidates` that no version uses any more."""
    if not candidates:
        return
    still_used = exists().where(VersionFile.sha256 == FileBlob.sha256)
    db.execute(delete(FileBlob).where(FileBlob.sha256.in_(candidates), ~still_used)
               .execution_options(synchronize_session=False))


def _trim(db: Session, project_id: uuid.UUID) -> set[str]:
    old_ids = db.scalars(select(ProjectVersion.id).where(ProjectVersion.project_id == project_id)
                         .order_by(ProjectVersion.version_no.desc()).offset(settings.versions_kept)).all()
    if not old_ids:
        return set()
    shas = set(db.scalars(select(VersionFile.sha256).where(VersionFile.version_id.in_(old_ids))).all())
    db.execute(delete(VersionFile).where(VersionFile.version_id.in_(old_ids)))
    db.execute(delete(ProjectVersion).where(ProjectVersion.id.in_(old_ids)))
    return shas


def save_version(db: Session, project: Project, files: dict[str, str], deleted: list[str],
                 replace: bool = False, message_id=None, run_id=None) -> tuple[bool, ProjectVersion | None]:
    files = {clean_path(p): c for p, c in files.items()}
    deleted = [clean_path(p) for p in deleted]
    for path, content in files.items():
        if len(content.encode("utf-8")) > settings.max_file_bytes:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE,
                                f"{path} is larger than {settings.max_file_bytes // 1000} KB.")

    for attempt in range(3):
        try:
            base = latest_version(db, project.id)
            current = version_manifest(db, base)
            new_map: dict[str, str] = {} if replace else dict(current)
            for path in deleted:
                new_map.pop(path, None)
            new_map.update(_put_blobs(db, files))

            if base is not None and list(new_map.items()) == list(current.items()):
                db.rollback()
                return False, base

            if len(new_map) > settings.max_project_files:
                raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE,
                                    f"A project can have at most {settings.max_project_files} files.")
            sizes = dict(db.execute(select(FileBlob.sha256, FileBlob.size)
                                    .where(FileBlob.sha256.in_(set(new_map.values())))).all()) if new_map else {}
            total = sum(sizes.get(sha, 0) for sha in new_map.values())
            if total > settings.max_project_bytes:
                raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE,
                                    f"A project can be at most {settings.max_project_bytes // 1_000_000} MB.")

            version = ProjectVersion(project_id=project.id, version_no=(base.version_no if base else 0) + 1,
                                     message_id=message_id, run_id=run_id, file_count=len(new_map), size=total)
            db.add(version)
            db.flush()
            db.add_all(VersionFile(version_id=version.id, path=p, sha256=s, position=i)
                       for i, (p, s) in enumerate(new_map.items()))
            project.updated_at = utcnow()
            db.flush()
            candidates = _trim(db, project.id) | (set(current.values()) - set(new_map.values()))
            gc_blobs(db, candidates)
            db.commit()
            return True, version
        except IntegrityError:
            # Another save for this project (or a blob clean-up) raced us. Start again.
            db.rollback()
            if attempt == 2:
                raise HTTPException(status.HTTP_409_CONFLICT, "The project changed at the same time. Try again.")
    return False, None  # unreachable


def delete_project(db: Session, project: Project) -> None:
    version_ids = db.scalars(select(ProjectVersion.id).where(ProjectVersion.project_id == project.id)).all()
    shas: set[str] = set()
    if version_ids:
        shas = set(db.scalars(select(VersionFile.sha256).where(VersionFile.version_id.in_(version_ids))).all())
        db.execute(delete(VersionFile).where(VersionFile.version_id.in_(version_ids)))
        db.execute(delete(ProjectVersion).where(ProjectVersion.id.in_(version_ids)))
    db.delete(project)
    db.flush()
    gc_blobs(db, shas)


def remove_chat(db: Session, chat: Chat) -> bool:
    """Delete a chat with its messages and agent runs, and its project when no other chat uses it. Callers commit.
    Returns True when the project went too."""
    project = db.get(Project, chat.project_id) if chat.project_id else None
    runs = db.scalars(select(AgentRun.id).where(AgentRun.chat_id == chat.id)).all()
    if runs:
        db.execute(update(ProjectVersion).where(ProjectVersion.run_id.in_(runs)).values(run_id=None))
        db.execute(delete(RunStep).where(RunStep.run_id.in_(runs)))
        db.execute(delete(AgentRun).where(AgentRun.id.in_(runs)))
    db.execute(delete(Message).where(Message.chat_id == chat.id))
    db.delete(chat)
    db.flush()
    if project is not None:
        others = db.scalar(select(Chat.id).where(Chat.project_id == project.id).limit(1))
        if others is None:
            delete_project(db, project)
            return True
    return False


def count_versions(db: Session, project_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(ProjectVersion)
                     .where(ProjectVersion.project_id == project_id)) or 0
