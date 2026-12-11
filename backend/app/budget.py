"""Cost alerts for the overall Forge Cloud budget (admin console: Limits and access).

After each Forge Cloud answer, Forge checks all of today's and this month's estimated cost (UTC) and emails the
Forge team (SUPPORT_EMAIL, through Resend: app/notify.py) once when:
- today's cost passes the daily alert amount (alert_cost_day),
- this month's cost reaches 80% of the monthly budget (budget_month),
- the budget is used up and Forge Cloud pauses for everyone (at 97%, like the other cost limits, leaving room for
  answers already running; app/ai/limits.py stops new ones).
Each alert is also in the audit log, so it shows even without email. Totals only: never who or what.
Changing an amount arms its alert again."""
import logging
import threading

from . import appsettings, notify
from .ai import limits
from .config import get_settings
from .db import SessionLocal
from .models import AuditEntry

log = logging.getLogger("forge.budget")
_lock = threading.Lock()


def _console() -> str:
    web = next((o for o in get_settings().cors_list if "localhost" not in o and "127.0.0.1" not in o), "")
    return f"\n\nThe admin console: {web}/admin/#overview" if web else ""


def _money(v) -> str:
    return f"${float(v):,.2f}"


def check_alerts() -> list[str]:
    """Send the alerts that are due. Returns their audit actions (for tests). Never raises."""
    try:
        s = appsettings.get_all()
        day_at, budget = s.get("alert_cost_day"), s.get("budget_month")
        if day_at is None and budget is None:
            return []
        with _lock:
            tot = limits.cost_totals(fresh=True)
            state = dict(appsettings.get("alert_state") or {})
            month_line = f"This month so far: {_money(tot['month'])}" + (f" of your {_money(budget)} budget." if budget is not None else ".")
            note = ("\n\nThese are estimates from the prices on the admin console's Forge Cloud page; your providers' bills "
                    "are the real amounts.")
            due = []
            key = f"{tot['day_key']}:{day_at}"
            if day_at is not None and tot["day"] >= float(day_at) and state.get("day") != key:
                state["day"] = key
                due.append(("cost_alert.day", f"Forge: Forge Cloud cost today passed {_money(day_at)}",
                            f"Forge Cloud has cost an estimated {_money(tot['day'])} today (UTC), past your alert at "
                            f"{_money(day_at)}. {month_line}{note}", {"today": tot["day"], "alert_at": day_at}))
            if budget is not None:
                pct = tot["month"] / float(budget) if budget else 1.0
                key = f"{tot['month_key']}:{budget}"
                if pct >= limits.COST_STOP_AT and state.get("paused") != key:
                    state["paused"] = state["warn"] = key
                    due.append(("cost_alert.paused", "Forge: Forge Cloud is paused, this month's budget is used",
                                f"Forge Cloud has used {round(pct * 100)}% of this month's {_money(budget)} budget "
                                f"({_money(tot['month'])}), so it is paused for everyone until the 1st (UTC). People can "
                                "keep going with their own keys or Local. To start it again now, raise the budget on the "
                                f"admin console's Limits and access page.{note}",
                                {"month": tot["month"], "budget": budget}))
                elif limits.COST_WARN_AT <= pct < limits.COST_STOP_AT and state.get("warn") != key:
                    state["warn"] = key
                    due.append(("cost_alert.warn", "Forge: 80% of this month's Forge Cloud budget is used",
                                f"Forge Cloud has used {round(pct * 100)}% of this month's {_money(budget)} budget "
                                f"({_money(tot['month'])}). At {round(limits.COST_STOP_AT * 100)}% it pauses for everyone "
                                f"until the 1st (UTC).{note}", {"month": tot["month"], "budget": budget}))
            if not due:
                return []
            appsettings.save({"alert_state": state})
            with SessionLocal() as db:
                for action, subject, text, detail in due:
                    emailed = notify.to_team(subject, text + _console())
                    db.add(AuditEntry(actor_id=None, actor_email="Forge", action=action, target="",
                                      detail=dict(detail, emailed=emailed)))
                db.commit()
            return [d[0] for d in due]
    except Exception:  # noqa: BLE001 - an alert must never break recording an answer
        log.exception("couldn't check the cost alerts")
        return []
