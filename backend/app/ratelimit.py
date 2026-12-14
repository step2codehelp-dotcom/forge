"""Small rate limiters. In memory: fine for one server instance (Render free runs exactly one). The sign-in
limits use the database when several copies run (shared_state), so a guesser can't spread over copies."""
import threading
import time
from collections import deque


class SlidingWindow:
    def __init__(self, limit: int, window_seconds: float):
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        q = self._hits.setdefault(key, deque())
        while q and now - q[0] > self.window:
            q.popleft()
        return q

    def blocked(self, key: str) -> bool:
        with self._lock:
            return len(self._prune(key, time.monotonic())) >= self.limit

    def hit(self, key: str) -> None:
        with self._lock:
            now = time.monotonic()
            self._prune(key, now).append(now)
            if len(self._hits) > 50_000:  # keep memory bounded
                for k in list(self._hits)[:10_000]:
                    if not self._hits[k]:
                        del self._hits[k]

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)


def shared_window(name: str, limit: int, window_seconds: float):
    """A SlidingWindow every copy of the server shares when limits live in the database."""
    from .config import get_settings
    if get_settings().uses_shared_state:
        from .ai.shared import DbWindow
        return DbWindow(name, limit, window_seconds)
    return SlidingWindow(limit, window_seconds)


# 10 failed logins per email + IP address in 15 minutes.
failed_logins = shared_window("login", limit=10, window_seconds=15 * 60)
# "Forgot password" requests: 5 per IP address an hour.
forgot_requests = shared_window("forgot", limit=5, window_seconds=60 * 60)
