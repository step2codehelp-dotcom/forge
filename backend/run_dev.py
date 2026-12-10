"""Start the backend for local development.

Applies database migrations, then serves the API on http://127.0.0.1:8000 with mock AI turned on.
Usage:  .venv/Scripts/python run_dev.py   (add --reload to restart on code changes)
"""
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.chdir(HERE)
sys.path.insert(0, str(HERE))
os.environ.setdefault("MOCK_AI", "1")

import uvicorn  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402


def ensure_demo_account() -> None:
    """Create the demo account from DEMO_EMAIL / DEMO_PASSWORD in .env (local development only)."""
    from sqlalchemy import select

    from app.config import get_settings
    from app.db import SessionLocal
    from app.models import User
    from app.security import hash_password

    s = get_settings()
    if not (s.demo_email and s.demo_password):
        return
    email = s.demo_email.strip().lower()
    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email)):
            print(f"Demo account ready: {email}")
            return
        db.add(User(email=email, password_hash=hash_password(s.demo_password)))
        db.commit()
        print(f"Demo account created: {email}")


def main() -> None:
    command.upgrade(Config(str(HERE / "alembic.ini")), "head")
    ensure_demo_account()
    uvicorn.run("app.main:app", host="127.0.0.1", port=int(os.environ.get("PORT", "8000")),
                reload="--reload" in sys.argv, proxy_headers=True)


if __name__ == "__main__":
    main()
