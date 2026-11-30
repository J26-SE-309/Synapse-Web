"""Accounts and project members (NFR5, app/auth.py): create an account, sign in and out, who is signed in, and who
may see a project."""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app import auth, tables
from app.auth import CurrentUser, DbSession
from app.config import get_settings

router = APIRouter(tags=["accounts"])

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class Account(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    name: str
    is_admin: bool = Field(description="Sees every project")


class Registration(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=8, max_length=200)


class Credentials(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class Member(BaseModel):
    user_id: int
    email: str
    name: str
    role: Literal["owner", "member"]
    added_at: datetime


class MemberAdd(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(max_length=254, pattern=EMAIL_PATTERN)
    role: Literal["owner", "member"] = "member"


def _unavailable() -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The platform database is not reachable")


def _secure(http: Request) -> bool:
    """Whether the session cookie is Secure (sent over HTTPS only): COOKIE_SECURE, or the request came over HTTPS,
    directly or through the proxy (deploy/Caddyfile), whose X-Forwarded-Proto uvicorn reads."""
    return get_settings().cookie_secure or http.url.scheme == "https"


def _signed_in(http: Request, response: Response, user: tables.User) -> Account:
    settings = get_settings()
    response.set_cookie(auth.COOKIE, auth.make_token(user.id), max_age=settings.session_hours * 3600, httponly=True,
                        samesite="lax", secure=_secure(http), path="/")
    return Account.model_validate(user)


@router.post("/auth/register", response_model=Account, status_code=status.HTTP_201_CREATED)
def register(request: Registration, http: Request, response: Response, session: DbSession) -> Account:
    """Create an account and sign in. The first account is the administrator."""
    email = request.email.lower()
    try:
        first = not session.scalar(select(func.count()).select_from(tables.User))
        if not first and not get_settings().allow_signup:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "New accounts are closed; ask the administrator")
        if session.scalar(select(tables.User).where(tables.User.email == email)) is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, "There is already an account for that email")
        user = tables.User(email=email, name=request.name, password_hash=auth.hash_password(request.password),
                           is_admin=first)
        session.add(user)
        session.commit()
        return _signed_in(http, response, user)
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "There is already an account for that email") from None
    except SQLAlchemyError:
        raise _unavailable() from None


@router.post("/auth/login", response_model=Account)
def login(request: Credentials, http: Request, response: Response, session: DbSession) -> Account:
    try:
        user = session.scalar(select(tables.User).where(tables.User.email == request.email.lower()))
    except SQLAlchemyError:
        raise _unavailable() from None
    if user is None or not auth.check_password(request.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password")
    return _signed_in(http, response, user)


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(http: Request, response: Response) -> None:
    response.delete_cookie(auth.COOKIE, path="/", httponly=True, samesite="lax", secure=_secure(http))


@router.get("/auth/me", response_model=Account)
def me(user: CurrentUser) -> Account:
    return Account.model_validate(user)


# ------------------------------------------------------------------ a project's members


def _members(session: DbSession, project_id: str) -> list[Member]:
    rows = session.execute(select(tables.ProjectMember, tables.User)
                           .join(tables.User, tables.ProjectMember.user_id == tables.User.id)
                           .where(tables.ProjectMember.project_id == project_id)
                           .order_by(tables.ProjectMember.added_at)).all()
    return [Member(user_id=user.id, email=user.email, name=user.name, role=member.role, added_at=member.added_at)
            for member, user in rows]


def _owner(session: DbSession, user: tables.User, project_id: str) -> None:
    """404 unless the account may see the project; 403 unless it may also manage it."""
    found = auth.role(session, user, project_id)
    if found is None or session.get(tables.Project, project_id) is None:
        raise auth.not_found(project_id)
    if found != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the project's owners change its members")


@router.get("/projects/{project_id}/members", response_model=list[Member])
def list_members(project_id: str, user: CurrentUser, session: DbSession) -> list[Member]:
    try:
        if auth.role(session, user, project_id) is None or session.get(tables.Project, project_id) is None:
            raise auth.not_found(project_id)
        return _members(session, project_id)
    except SQLAlchemyError:
        raise _unavailable() from None


@router.post("/projects/{project_id}/members", response_model=list[Member], status_code=status.HTTP_201_CREATED)
def add_member(project_id: str, request: MemberAdd, user: CurrentUser, session: DbSession) -> list[Member]:
    """Let someone with an account see the project (or make them an owner)."""
    try:
        _owner(session, user, project_id)
        added = session.scalar(select(tables.User).where(tables.User.email == request.email.lower()))
        if added is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Nobody has an account with that email yet")
        member = session.get(tables.ProjectMember, (project_id, added.id))
        if member is None:
            session.add(tables.ProjectMember(project_id=project_id, user_id=added.id, role=request.role))
        else:
            member.role = request.role
        session.commit()
        return _members(session, project_id)
    except SQLAlchemyError:
        raise _unavailable() from None


@router.delete("/projects/{project_id}/members/{user_id}", response_model=list[Member])
def remove_member(project_id: str, user_id: int, user: CurrentUser, session: DbSession) -> list[Member]:
    try:
        _owner(session, user, project_id)
        member = session.get(tables.ProjectMember, (project_id, user_id))
        if member is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Not a member of this project")
        owners = session.scalar(select(func.count()).select_from(tables.ProjectMember).where(
            tables.ProjectMember.project_id == project_id, tables.ProjectMember.role == "owner"))
        if member.role == "owner" and owners == 1:
            raise HTTPException(status.HTTP_409_CONFLICT, "A project keeps at least one owner")
        session.delete(member)
        session.commit()
        return _members(session, project_id)
    except SQLAlchemyError:
        raise _unavailable() from None
