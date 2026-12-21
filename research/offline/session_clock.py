"""2024–2026 US regular-equity session labels for the offline earnings pilot.

Sources and scope in docs/earnings-archive.md. Only exchange weekdays use
the offsets below. Never infer an offset for a user-supplied wall time.
"""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
import re


# NYSE Group holiday bulletins, plus the ad hoc 2025-01-09 closure.
# January 2027 through the 11th supplies look-through for December exits.
_CLOSED = frozenset(date.fromisoformat(d) for d in """
    2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27
    2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25
    2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26
    2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25
    2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25
    2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 2027-01-01
""".split())
_SHORT = frozenset(date.fromisoformat(d) for d in """
    2024-07-03 2024-11-29 2024-12-24 2025-07-03 2025-11-28
    2025-12-24 2026-11-27 2026-12-24
""".split())
_UTC = timezone.utc
_EPOCH = datetime(1970, 1, 1, tzinfo=_UTC)
_MS = timedelta(milliseconds=1)
_STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?Z")


def utc_ms(value):
    """Parse UTC at millisecond precision. Reject truncation, offsets and date-only input."""
    if not isinstance(value, str) or not _STAMP.fullmatch(value):
        raise ValueError("Expected UTC timestamp ending in Z with at most three decimal places")
    try:
        instant = datetime.fromisoformat(value)
    except ValueError:
        raise ValueError("Invalid UTC timestamp") from None
    return (instant - _EPOCH) // _MS


def iso(ms):
    return (_EPOCH + ms * _MS).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _open(day):
    if not date(2024, 1, 1) <= day <= date(2027, 1, 11):
        raise ValueError("Session outside the verified calendar")
    return day.weekday() < 5 and day not in _CLOSED


def _et(day, hour, minute=0):
    # Second Sunday in March to first Sunday in November, never a session.
    march = date(day.year, 3, 8)
    november = date(day.year, 11, 1)
    start = march + timedelta(days=6 - march.weekday())
    end = november + timedelta(days=6 - november.weekday())
    offset = -4 if start <= day < end else -5
    wall = datetime.combine(day, time(hour, minute), timezone(timedelta(hours=offset)))
    return (wall - _EPOCH) // _MS


@dataclass(frozen=True)
class Clocks:
    close: int
    midnight: int
    decision: int
    entry: int
    exit: int

    def timestamps(self):
        return {name: iso(ms) for name, ms in vars(self).items()}


def session_clock(session):
    """After-close cohort. Enter next session, exit five sessions after entry."""
    if not isinstance(session, str):
        raise ValueError("Expected a session date")
    day = date.fromisoformat(session)
    if day.isoformat() != session or day.year > 2026 or not _open(day):
        raise ValueError("Expected an open YYYY-MM-DD session")
    future = []
    cursor = day
    while len(future) < 6:
        cursor += timedelta(days=1)
        if _open(cursor):
            future.append(cursor)
    return Clocks(
        close=_et(day, 13 if day in _SHORT else 16),
        midnight=_et(day, 0) + 86_400_000,
        decision=_et(future[0], 9, 39),
        entry=_et(future[0], 9, 40),
        exit=_et(future[5], 9, 40),
    )
