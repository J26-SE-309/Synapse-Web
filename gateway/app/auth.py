"""Sign-in and project access (NFR5): accounts, the session cookie, and who may see which project.

Accounts live in the platform database with scrypt password hashes (hashlib: n = 2^14, r = 8, p = 1). Signing in
sets an HttpOnly session cookie that names the account and when it expires, signed with SESSION_SECRET
(HMAC-SHA256): the gateway keeps no session state, so any number of gateway processes can answer (NFR8). Signing
out removes the cookie.

The first account is the administrator, who sees every project (the development projects too). Anyone else sees
the projects they are a member of: whoever creates a project owns it, and its owners add members by email. A
project someone may not see answers 404, as if it did not exist, so neither its data nor its existence leaks
across projects.
"""

import hashlib
import hmac
import logging
import secrets
import time
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import tables
from app.config import get_settings
from app.db import get_session

COOKIE = "synapse_session"
SCRYPT = {"n": 2**14, "r": 8, "p": 1, "dklen": 32}
log = logging.getLogger(__name__)
_made_secret: bytes | None = None

DbSession = Annotated[Session, Depends(get_session)]


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, **SCRYPT)
    return f"scrypt${salt.hex()}${digest.hex()}"


def check_password(password: str, stored: str) -> bool:
    try:
        scheme, salt, digest = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    candidate = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt), **SCRYPT)
    return hmac.compare_digest(candidate.hex(), digest)


def _secret() -> bytes:
    global _made_secret
    configured = get_settings().session_secret
    if configured:
        return configured.encode("utf-8")
    if _made_secret is None:
        _made_secret = secrets.token_bytes(32)
        log.warning("SESSION_SECRET is not set: sessions end when the gateway restarts")
    return _made_secret


def _sign(payload: str) -> str:
    return hmac.new(_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def make_token(user_id: int, now: float | None = None) -> str:
    expires = int((now if now is not None else time.time()) + get_settings().session_hours * 3600)
    payload = f"{user_id}.{expires}"
    return f"{payload}.{_sign(payload)}"


def read_token(token: str, now: float | None = None) -> int | None:
    """The account the token names, or None when it is forged, malformed or expired."""
    try:
        user_id, expires, signature = token.split(".")
        valid = hmac.compare_digest(_sign(f"{user_id}.{expires}"), signature)
        alive = int(expires) >= (now if now is not None else time.time())
        return int(user_id) if valid and alive else None
    except ValueError:
        return None


def current_user(request: Request, session: DbSession) -> tables.User:
    """FastAPI dependency: the signed-in account; 401 without a valid session."""
    token = request.cookies.get(COOKIE)
    user_id = read_token(token) if token else None
    if user_id is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in first")
    try:
        user = session.get(tables.User, user_id)
    except SQLAlchemyError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The platform database is not reachable") from None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in first")
    return user


CurrentUser = Annotated[tables.User, Depends(current_user)]


def visible_projects(session: Session, user: tables.User) -> set[str] | None:
    """The ids of the projects the account may see; None for the administrator (every project)."""
    if user.is_admin:
        return None
    return set(session.scalars(select(tables.ProjectMember.project_id)
                               .where(tables.ProjectMember.user_id == user.id)))


def role(session: Session, user: tables.User, project_id: str) -> str | None:
    """owner, member, or None (no access); the administrator counts as an owner of every project."""
    if user.is_admin:
        return "owner"
    member = session.get(tables.ProjectMember, (project_id, user.id))
    return member.role if member else None


def not_found(project_id: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"No project '{project_id}'")


def project_member(project_id: str, user: CurrentUser, session: DbSession) -> None:
    """FastAPI dependency for every route under /projects/{project_id}: 404 unless the account may see it."""
    try:
        allowed = role(session, user, project_id) is not None
    except SQLAlchemyError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The platform database is not reachable") from None
    if not allowed:
        raise not_found(project_id)
