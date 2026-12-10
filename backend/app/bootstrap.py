"""Create the admin account on start-up from ADMIN_EMAIL and ADMIN_PASSWORD. Nobody registers as admin."""
import logging
from datetime import datetime, timezone

from email_validator import EmailNotValidError, validate_email
from sqlalchemy import func, select, update

from .config import get_settings
from .db import SessionLocal
from .models import RefreshToken, User
from .security import hash_password

log = logging.getLogger("forge.admin")


def _sign_out_everywhere(db, user_id) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=datetime.now(timezone.utc)))


def ensure_admin() -> str:
    """Returns what happened, for the log: none | created | promoted | reset | ready."""
    s = get_settings()
    email = s.admin_email.strip().lower()
    if not email:
        return "none"
    try:   # the same check sign-in uses, so the admin can actually sign in with this address
        validate_email(email, check_deliverability=False)
    except EmailNotValidError as e:
        log.error("ADMIN_EMAIL %r can't be used to sign in (%s): no admin account was set up.", email, e)
        return "none"
    if len(s.admin_password) < 8:
        log.error("ADMIN_EMAIL is set but ADMIN_PASSWORD is shorter than 8 characters: no admin account was set up.")
        return "none"
    with SessionLocal() as db:
        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if user is None:
            db.add(User(email=email, password_hash=hash_password(s.admin_password), role="admin"))
            db.commit()
            log.info("Admin account created: %s", email)
            return "created"
        if not user.is_admin:
            # Someone registered this address before the admin was set up. Only the server operator knows
            # ADMIN_PASSWORD, so the account is taken over: new password, admin role, every old session ended.
            user.role, user.disabled = "admin", False
            user.password_hash = hash_password(s.admin_password)
            _sign_out_everywhere(db, user.id)
            db.commit()
            log.warning("Existing account %s became the admin; its password was replaced and its sessions ended.", email)
            return "promoted"
        if s.admin_password_reset:
            user.password_hash = hash_password(s.admin_password)
            user.disabled = False
            _sign_out_everywhere(db, user.id)
            db.commit()
            log.warning("Admin password for %s was reset from ADMIN_PASSWORD. Remove ADMIN_PASSWORD_RESET now.", email)
            return "reset"
        return "ready"
