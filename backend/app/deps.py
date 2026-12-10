"""Shared request dependencies."""
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .security import decode_access_token

DISABLED = "This account is turned off. Ask your admin to turn it back on."


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    user_id = decode_access_token(token) if scheme.lower() == "bearer" and token else None
    user = db.get(User, user_id) if user_id else None
    if user is None or user.disabled:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=DISABLED if user is not None else "Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    """Checked on the server for every admin request: hiding the page is not the protection."""
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the admin can do this.")
    return user


def client_ip(request: Request) -> str:
    # Render puts the real client address first in X-Forwarded-For.
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
