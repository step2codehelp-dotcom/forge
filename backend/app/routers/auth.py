"""Register, sign in, refresh, sign out, change password, forgot password, and the public server settings."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from .. import appsettings, notify
from ..deps import DISABLED, client_ip, get_current_user
from ..models import PasswordRequest, RefreshToken, User
from ..ai.limits import quota_status
from ..ratelimit import failed_logins, forgot_requests
from ..schemas import Credentials, ForgotPassword, PasswordChange, RefreshIn, TokenOut, UserOut

MAX_OPEN_REQUESTS = 500   # beyond this, new "forgot password" requests are not stored (spam guard)
from ..security import (
    create_access_token, hash_password, hash_token, new_refresh_token, verify_password,
)

router = APIRouter(prefix="/api", tags=["auth"])
settings = get_settings()


def _as_aware(dt: datetime) -> datetime:
    # SQLite returns naive datetimes; treat them as UTC.
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _issue_tokens(db: Session, user: User) -> TokenOut:
    token, token_hash, expires = new_refresh_token()
    db.add(RefreshToken(user_id=user.id, token_hash=token_hash, expires_at=expires))
    user.last_seen_at = datetime.now(timezone.utc)   # sign-in and each refresh (about every 15 minutes in use)
    db.commit()
    return TokenOut(
        access_token=create_access_token(user.id),
        refresh_token=token,
        expires_in=settings.access_token_minutes * 60,
        user=UserOut.model_validate(user),
    )


@router.post("/auth/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
def register(body: Credentials, db: Session = Depends(get_db)):
    if appsettings.get("signup") != "open":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "New accounts are created by the admin here. Ask them for one.")
    email = body.email.strip().lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists. Sign in instead.")
    user = User(email=email, password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists. Sign in instead.")
    return _issue_tokens(db, user)


@router.post("/auth/login", response_model=TokenOut)
def login(body: Credentials, request: Request, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    key = f"{email}|{client_ip(request)}"
    if failed_logins.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Wait 15 minutes and try again.")
    user = db.scalar(select(User).where(User.email == email))
    if not verify_password(user.password_hash if user else None, body.password):
        failed_logins.hit(key)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password.")
    failed_logins.reset(key)
    if user.disabled:
        raise HTTPException(status.HTTP_403_FORBIDDEN, DISABLED)
    return _issue_tokens(db, user)


@router.post("/auth/refresh", response_model=TokenOut)
def refresh(body: RefreshIn, db: Session = Depends(get_db)):
    row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(body.refresh_token)))
    now = datetime.now(timezone.utc)
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in again.")
    if row.revoked_at is not None:
        # A used token came back: someone may have copied it. Sign this user out everywhere.
        db.execute(update(RefreshToken).where(RefreshToken.user_id == row.user_id,
                                              RefreshToken.revoked_at.is_(None)).values(revoked_at=now))
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in again.")
    if _as_aware(row.expires_at) <= now:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Your session expired. Please sign in again.")
    user = db.get(User, row.user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in again.")
    if user.disabled:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, DISABLED)
    # Rotate: each refresh token works once. The conditional update makes two requests racing with
    # the same token unable to both succeed.
    used = db.execute(update(RefreshToken).where(RefreshToken.id == row.id, RefreshToken.revoked_at.is_(None))
                      .values(revoked_at=now).execution_options(synchronize_session=False))
    if used.rowcount != 1:
        db.rollback()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please sign in again.")
    return _issue_tokens(db, user)


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(body: RefreshIn, db: Session = Depends(get_db)):
    row = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(body.refresh_token)))
    if row is not None and row.revoked_at is None:
        row.revoked_at = datetime.now(timezone.utc)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    out = UserOut.model_validate(user)
    out.quota = quota_status(user.id)
    return out


@router.post("/auth/password", response_model=TokenOut)
def change_password(body: PasswordChange, request: Request, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    """Change your own password. Every other session is signed out; this one gets fresh tokens."""
    key = f"pw|{user.id}|{client_ip(request)}"
    if failed_logins.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Wait 15 minutes and try again.")
    if not verify_password(user.password_hash, body.current_password):
        failed_logins.hit(key)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your current password is not right.")
    failed_logins.reset(key)
    if body.new_password == body.current_password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose a new password, different from the current one.")
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=datetime.now(timezone.utc)))
    db.commit()
    return _issue_tokens(db, user)


@router.post("/auth/forgot", status_code=status.HTTP_202_ACCEPTED)
def forgot_password(body: ForgotPassword, request: Request, db: Session = Depends(get_db)):
    """Ask the Forge team for a temporary password. The admin answers it in the admin console.

    The answer is the same whether or not an account has this email, so it can't be used to find accounts.
    """
    key = f"forgot|{client_ip(request)}"
    if forgot_requests.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many requests. Wait an hour and try again.")
    forgot_requests.hit(key)
    email = body.email.strip().lower()
    note = " ".join(body.note.split())[:500]
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    existing = db.scalar(select(PasswordRequest).where(PasswordRequest.email == email, PasswordRequest.status == "open"))
    if existing is not None:
        # One open request per email: asking again just refreshes it.
        existing.created_at = datetime.now(timezone.utc)
        if note:
            existing.note = note
        db.commit()
    elif (db.scalar(select(func.count()).select_from(PasswordRequest).where(PasswordRequest.status == "open")) or 0) < MAX_OPEN_REQUESTS:
        db.add(PasswordRequest(email=email, user_id=user.id if user else None, note=note))
        db.commit()
        account = ("Account: yes" + (" (turned off)" if user.disabled else "")) if user else "Account: none with this email"
        notify.to_team(f"Forge: password request from {email}",
                       f"{email} asked for a new Forge password.\n{account}\n"
                       + (f"Their note: {note}\n" if note else "")
                       + "\nOpen the Forge admin console, Users, to make a temporary password, then email it to them.")
    return {"ok": True, "support_email": settings.support_email.strip()}


@router.get("/config")
def public_config():
    """What the sign-in screen and the app need before anyone signs in. Nothing secret."""
    a = appsettings.get_all()
    return {"signup": a["signup"], "maintenance": a["maintenance"], "maintenance_message": a["maintenance_message"],
            "allow_byok": a["allow_byok"], "allow_local": a["allow_local"],
            "support_email": settings.support_email.strip()}
