"""Projects, versions and restore."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..access import project_for
from ..db import get_db
from ..deps import get_current_user
from ..models import Project, ProjectVersion, User, utcnow
from ..schemas import (
    FilesOut, ProjectIn, ProjectOut, ProjectPatch, SaveVersionOut, VersionIn, VersionOut,
)
from ..storage import (
    delete_project, get_version, latest_version, save_version, version_contents,
)

router = APIRouter(prefix="/api/projects", tags=["projects"])


def own_project(db: Session, user: User, project_id: uuid.UUID) -> Project:
    project = db.get(Project, project_id)
    if project is None or project.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found.")
    return project


@router.get("", response_model=list[ProjectOut])
def list_projects(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(Project).where(Project.user_id == user.id).order_by(Project.updated_at.desc())).all()


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectIn, response: Response, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    if body.id is not None:
        existing = db.get(Project, body.id)
        if existing is not None:
            if existing.user_id != user.id:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found.")
            response.status_code = status.HTTP_200_OK
            return existing
    project = Project(id=body.id or uuid.uuid4(), user_id=user.id, name=body.name,
                      template=body.template, source=body.source)
    db.add(project)
    db.commit()
    return project


@router.get("/{project_id}", response_model=ProjectOut)
def read_project(project_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return project_for(db, user, project_id)[0]


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(project_id: uuid.UUID, body: ProjectPatch, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    project = own_project(db, user, project_id)
    if body.name is not None:
        project.name = body.name
        project.updated_at = utcnow()
    db.commit()
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_project(project_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    delete_project(db, own_project(db, user, project_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{project_id}/files", response_model=FilesOut)
def read_files(project_id: uuid.UUID, version: int | None = None, user: User = Depends(get_current_user),
               db: Session = Depends(get_db)):
    project, _ = project_for(db, user, project_id)
    v = get_version(db, project.id, version) if version is not None else latest_version(db, project.id)
    if version is not None and v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That version no longer exists.")
    return FilesOut(version_no=v.version_no if v else 0, files=version_contents(db, v))


@router.post("/{project_id}/versions", response_model=SaveVersionOut)
def create_version(project_id: uuid.UUID, body: VersionIn, response: Response,
                   user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project, _ = project_for(db, user, project_id, "edit")
    created, version = save_version(db, project, body.files, body.deleted, body.replace,
                                    message_id=body.message_id, run_id=body.run_id)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return SaveVersionOut(created=created, version=VersionOut.model_validate(version) if version else None)


@router.get("/{project_id}/versions", response_model=list[VersionOut])
def list_versions(project_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    project, _ = project_for(db, user, project_id)
    return db.scalars(select(ProjectVersion).where(ProjectVersion.project_id == project.id)
                      .order_by(ProjectVersion.version_no.desc())).all()


@router.post("/{project_id}/restore/{version_no}", response_model=SaveVersionOut)
def restore_version(project_id: uuid.UUID, version_no: int, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    project, _ = project_for(db, user, project_id, "edit")
    old = get_version(db, project.id, version_no)
    if old is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That version no longer exists.")
    created, version = save_version(db, project, version_contents(db, old), [], replace=True)
    return SaveVersionOut(created=created, version=VersionOut.model_validate(version) if version else None)
