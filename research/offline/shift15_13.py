"""Offline timestamp precision check for synthetic text fields.

Only None is missing. A calendar date retains its reporting day and any
separately supplied offset. An instant needs T, seconds, at most six decimal
places and either Z or a signed HH:MM offset. This profile excludes -00:00
(unknown local offset), leap seconds and timezone names. Never infer a zone.
"""
from datetime import date, datetime, timezone
import json
import re


_DAY = r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
_OFFSET = r"(?:Z|(?!-00:00)[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])"
_STAMP = _DAY + r"T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?" + _OFFSET


def _instant(value):
    if isinstance(value, str) and re.fullmatch(_STAMP, value):
        try:
            return datetime.fromisoformat(value).astimezone(timezone.utc)
        except (ValueError, OverflowError):
            # Includes a valid local year whose UTC conversion is out of range.
            pass
    return None


def classify(value, *, date_offset=None):
    """Return JSON-ready precision and either a reporting date or a UTC instant."""
    result = dict(state="invalid", date=None, date_offset=None, instant=None)
    if isinstance(value, str) and re.fullmatch(_DAY, value):
        if date_offset is not None and (
            not isinstance(date_offset, str) or not re.fullmatch(_OFFSET, date_offset)
        ):
            return result
        try:
            date.fromisoformat(value)
        except ValueError:
            return result
        return dict(result, state="coarse", date=value, date_offset=date_offset)
    if date_offset is not None:
        return result
    if value is None:
        return dict(result, state="missing")
    stamp = _instant(value)
    if stamp is None:
        return result
    return dict(result, state="exact", instant=stamp.isoformat().replace("+00:00", "Z"))


def eligible(a, b, p, r):
    """Check the restart bounds, publication and receipt. All four must be exact."""
    start, end, publication, receipt = map(_instant, (a, b, p, r))
    return (None not in (start, end, publication, receipt)
            and start <= end <= publication <= receipt)


def demo():
    values = [None, "2026-01-02", "2026-01-02T00:15:00+05:30",
              "2026-01-02T00:00:00Z", "2026-01-02T00:15:00"]
    return [dict(input=value, **classify(value)) for value in values]


if __name__ == "__main__":
    print(json.dumps(demo(), indent=2))
