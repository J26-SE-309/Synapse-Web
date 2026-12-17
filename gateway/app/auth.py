"""Sign-in and project access (NFR5): accounts, the session cookie, and who may see which project.

Accounts live in the platform database with scrypt password hashes (hashlib: n = 2^14, r = 8, p = 1). Signing in
sets an HttpOnly session cookie that names the account and when it expires, signed with SESSION_SECRET
(HMAC-SHA256): the gateway keeps no session state, so any number of gateway processes can answer (NFR8). Signing
out removes the cookie.

The first account is the administrator, who sees every project (the development projects too). Anyone else sees
the projects they are a member of: whoever creates a project owns it, and its owners add members by email. A
project someone may not see answers 404, as if it did not exist, so neither its data nor its existence leaks
across projects.

A forgotten password is reset through a single-use link emailed to the account (app/mailer.py). Only a SHA-256
hash of the link's token is stored, the link expires after RESET_MINUTES, and choosing the new password ends
every older session of the account.
"""

import hashlib
import hmac
import logging
import secrets
import time
from datetime import UTC, datetime, timedelta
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
RESET_PAUSE_SECONDS = 60  # at most one reset email a minute per account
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


def issued_at(token: str) -> int:
    """When a (valid) session token was made, in seconds: its expiry minus the session length."""
    return int(token.split(".")[1]) - get_settings().session_hours * 3600


def _aware(moment: datetime) -> datetime:
    """SQLite gives back times without their time zone; they are stored in UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def current_user(request: Request, session: DbSession) -> tables.User:
    """FastAPI dependency: the signed-in account; 401 without a valid session, or with one started before the
    password last changed (a reset signs out everywhere else)."""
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
    if user.password_changed_at and issued_at(token) < _aware(user.password_changed_at).timestamp():
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in first")
    return user


# ------------------------------------------------------------------ forgotten passwords


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_reset(session: Session, user: tables.User) -> str | None:
    """A single-use reset token for the account, valid for RESET_MINUTES (only its hash is stored). None when one
    was made in the last RESET_PAUSE_SECONDS, so the form can't be used to flood someone's inbox."""
    now = datetime.now(UTC)
    recent = session.scalar(select(tables.PasswordReset).where(
        tables.PasswordReset.user_id == user.id,
        tables.PasswordReset.created_at > now - timedelta(seconds=RESET_PAUSE_SECONDS)))
    if recent is not None:
        return None
    token = secrets.token_urlsafe(32)
    session.add(tables.PasswordReset(token_hash=_token_hash(token), user_id=user.id, created_at=now,
                                     expires_at=now + timedelta(minutes=get_settings().reset_minutes)))
    return token


def use_reset(session: Session, token: str, password: str) -> tables.User | None:
    """Set the new password with a reset token; None when the token is unknown, used or expired. Every other link
    of the account stops working, and its sessions end (password_changed_at)."""
    now = datetime.now(UTC)
    reset = session.get(tables.PasswordReset, _token_hash(token))
    if reset is None or reset.used_at is not None or _aware(reset.expires_at) < now:
        return None
    user = session.get(tables.User, reset.user_id)
    if user is None:
        return None
    user.password_hash = hash_password(password)
    user.password_changed_at = now.replace(microsecond=0)  # whole seconds, like the session tokens
    for pending in session.scalars(select(tables.PasswordReset).where(tables.PasswordReset.user_id == user.id,
                                                                      tables.PasswordReset.used_at.is_(None))):
        pending.used_at = now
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
