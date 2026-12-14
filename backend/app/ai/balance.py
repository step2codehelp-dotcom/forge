"""Which Forge Cloud model key answers next.

Forge Cloud has an ordered list of models (the person's choice first, then the admin's order; Code mode puts
big models first), and each model can run on several provider keys. For each answer the picker:

- keeps the model order: a later model is used only when every key of the earlier ones is resting after
  a failure, at its limit, or already tried for this answer;
- within a model, takes the key with the most room left this minute and today, so the keys share the load;
- passes over keys at their per-minute or per-day limit before the provider has to refuse them;
- waits a few seconds for the chosen model when its keys free up soon, rather than switching to another model;
- when every key of every model is at its limit, says how long until the first one frees up.
"""
import time
from dataclasses import dataclass, field

from . import limits
from .gateway import Target

SHORT_WAIT = 10.0   # the chosen model frees up within this many seconds: wait for it rather than switch


def load(use: tuple[int, int, float | None] | None, t: Target) -> tuple[float, float]:
    """How busy a key is, for spreading requests: this minute's share of its limit, then today's."""
    minute, day = (use[0], use[1]) if use else (0, 0)
    return minute / (t.rpm or 60), day / (t.rpd or 1000)


@dataclass
class Picker:
    targets: list[Target]
    tried: set[str] = field(default_factory=set)
    full: dict[str, float] = field(default_factory=dict)   # model -> seconds until one of its keys has room
    waited_first: bool = False

    def keys(self) -> list[str]:
        return [t.slot for t in self.targets]

    def left(self) -> list[Target]:
        """Keys not tried for this answer and not resting, in the model order."""
        snap = limits.cooldowns.snapshot()
        return [t for t in self.targets if t.slot not in self.tried and t.slot not in snap]

    async def next(self) -> tuple[Target | None, float | None]:
        """(the key to try, 0), or (None, seconds to wait before asking again), or (None, None): nothing left."""
        cands = self.left()
        if not cands:
            return None, None
        now = time.time()
        use = await limits.off_loop(limits.deploys.usage, [t.slot for t in cands])
        groups: dict[str, list[Target]] = {}
        for t in cands:
            groups.setdefault(t.family, []).append(t)
        waits: dict[str, float] = {}
        for gi, (family, members) in enumerate(groups.items()):
            members = sorted(members, key=lambda t: load(use.get(t.slot), t))   # stable: the admin's key order on ties
            for t in members:
                wait = limits.deploy_wait(use.get(t.slot), t.rpm, t.rpd, now)
                if wait <= 0 and gi > 0 and not self.waited_first:
                    # The chosen model is only full for a moment: wait for it rather than switch models.
                    first = list(groups)[0]
                    soon = self.full.get(first)
                    if soon is not None and soon <= SHORT_WAIT:
                        self.waited_first = True
                        return None, soon
                if wait <= 0:
                    wait = await limits.off_loop(limits.deploys.take, t.slot, t.rpm, t.rpd)
                if wait <= 0:
                    self.tried.add(t.slot)
                    return t, 0.0
                waits[t.slot] = wait
            self.full[family] = min(waits[t.slot] for t in members)
        return None, min(waits.values())

    def why_passed(self, family: str) -> tuple[str, float | None]:
        """Why a model wasn't used: (error code, seconds until it is back, if known)."""
        rest = limits.model_rest([t.slot for t in self.targets if t.family == family])
        if rest is not None:
            until, code = rest
            return code, max(0.0, until.timestamp() - time.time())
        wait = self.full.get(family)
        if wait is not None:
            return ("quota_exceeded" if wait > 3600 else "rate_limited"), wait
        return "rate_limited", None
