"""Start the app: the API and the web page on http://localhost:8000 (or PORT from .env)."""
import os
from pathlib import Path

import uvicorn


def load_env(path: str = ".env") -> None:
    """Read KEY=value lines from .env into the environment (without overriding real variables)."""
    p = Path(path)
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


if __name__ == "__main__":
    load_env()
    port = int(os.environ.get("PORT", "8000"))
    print(f"Open http://localhost:{port}")
    uvicorn.run("backend.main:app", host="127.0.0.1", port=port, reload=True)
