"""The platform's projects. A project is one team's backlog and sprints; every component keys its data by the
project's id, and the web app's project picker lists them from here."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app import auth, keys, tables
from app.auth import CurrentUser
from app.db import get_session

router = APIRouter(tags=["projects"])

# A short key like a Jira project key: capitals and digits, words joined by single hyphens (TUTOR, SYN-STEADY).
PROJECT_ID_PATTERN = r"^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$"


class ProjectCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: str = Field(min_length=2, max_length=32, pattern=PROJECT_ID_PATTERN,
                    description="Short key the components store data under, e.g. TUTOR; it cannot change later")
    name: str = Field(min_length=1, max_length=80)
    key: str | None = Field(default=None, min_length=2, max_length=keys.KEY_MAX, pattern=keys.KEY_PATTERN,
                            description="Prefix of its story and sprint ids, e.g. MFP for MFP-12; empty: the name's "
                                        "initials. It cannot change later")
    description: str = Field(default="", max_length=500)


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)


class Project(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    key: str = Field(description="Prefix of its story and sprint ids (MFP-12, MFP-S5)")
    description: str
    data_source: Literal["platform", "tawos", "synthetic"] = Field(
        description="platform: created in Synapse; tawos: a TAWOS project's sprints replayed")
    created_at: datetime


DbSession = Annotated[Session, Depends(get_session)]


def _unavailable() -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The platform database is not reachable")


def _found(session: Session, project_id: str, user: tables.User) -> tables.Project:
    """The project, or 404 when it does not exist or the account may not see it (NFR5: no data, not even that
    it exists)."""
    project = session.get(tables.Project, project_id)
    if project is None or auth.role(session, user, project_id) is None:
        raise auth.not_found(project_id)
    return project


@router.get("/projects/key-suggestion")
def suggest_key(name: str, user: CurrentUser, session: DbSession) -> dict[str, str]:
    """A free key for a project with this name (the name's initials)."""
    try:
        return {"key": keys.suggest(name, set(session.scalars(select(tables.Project.key))))}
    except SQLAlchemyError:
        raise _unavailable() from None


@router.get("/projects", response_model=list[Project])
def list_projects(user: CurrentUser, session: DbSession) -> list[Project]:
    """The projects the account may see (every one for the administrator), by name."""
    try:
        visible = auth.visible_projects(session, user)
        query = select(tables.Project).order_by(tables.Project.name, tables.Project.id)
        if visible is not None:
            query = query.where(tables.Project.id.in_(visible))
        return [Project.model_validate(row) for row in session.scalars(query)]
    except SQLAlchemyError:
        raise _unavailable() from None


@router.post("/projects", response_model=Project, status_code=status.HTTP_201_CREATED)
def create_project(request: ProjectCreate, user: CurrentUser, session: DbSession) -> Project:
    """Create a project; the account that creates it owns it. Ids are unique across the platform, so a taken id is
    reported even when its project is someone else's."""
    try:
        if session.get(tables.Project, request.id) is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, f"A project with the id '{request.id}' already exists")
        taken = set(session.scalars(select(tables.Project.key)))
        if request.key in taken:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Another project already uses the key '{request.key}'")
        values = request.model_dump()
        values["key"] = request.key or keys.suggest(request.name, taken)
        project = tables.Project(**values, data_source="platform")
        session.add(project)
        session.flush()
        session.add(tables.ProjectMember(project_id=project.id, user_id=user.id, role="owner"))
        session.commit()
        return Project.model_validate(project)
    except IntegrityError:  # created by someone else in the meantime
        raise HTTPException(status.HTTP_409_CONFLICT, f"A project with the id '{request.id}' already exists") from None
    except SQLAlchemyError:
        raise _unavailable() from None


@router.get("/projects/{project_id}", response_model=Project)
def get_project(project_id: str, user: CurrentUser, session: DbSession) -> Project:
    try:
        return Project.model_validate(_found(session, project_id, user))
    except SQLAlchemyError:
        raise _unavailable() from None


@router.patch("/projects/{project_id}", response_model=Project)
def update_project(project_id: str, request: ProjectUpdate, user: CurrentUser, session: DbSession) -> Project:
    """Rename a project or change its description. The id stays: the components' data is stored under it."""
    try:
        project = _found(session, project_id, user)
        for name, value in request.model_dump(exclude_unset=True, exclude_none=True).items():
            setattr(project, name, value)
        session.commit()
        return Project.model_validate(project)
    except SQLAlchemyError:
        raise _unavailable() from None
