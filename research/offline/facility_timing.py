"""Offline restart timing for one facility, unit and disruption at a time.

The caller supplies one issuer's append-only tapes. Guidance and notice revisions
are separate positive, increasing issuer sequences. The highest visible revision
wins regardless of publication order, even if a correction is unusable.
Guidance.recorded_at is when the target was first known locally.

All intervals are closed. Exact refers to timestamp precision at both bounds.
An interval can confirm operation while leaving its relation to guidance unclear.
No trading interpretation or claim about the first public announcement is made.
"""
from dataclasses import dataclass
from datetime import datetime, timezone
import json


@dataclass(frozen=True)
class Guidance:
    recorded_at: datetime
    target_start: datetime
    target_end: datetime
    revision: int = 1


@dataclass(frozen=True)
class Notice:
    received_at: datetime
    published_at: datetime | None
    actual_start: datetime | None = None
    actual_end: datetime | None = None
    revision: int = 1
    kind: str = "confirmed"
    quality: str = "exact"


def _utc(value):
    if not isinstance(value, datetime) or value.utcoffset() is None:
        raise ValueError("Expected a timezone-aware datetime")
    return value.astimezone(timezone.utc)


def _latest(entries):
    """Resolve only visible revisions. Redelivery must never move first receipt."""
    first, newest = None, []
    for stamp, row in entries:
        if type(row.revision) is not int or row.revision < 1:
            raise ValueError("Expected a positive integer revision")
        if not newest or row.revision > newest[0].revision:
            newest = [row]
            first = stamp
        elif row.revision == newest[0].revision:
            newest.append(row)
            first = min(stamp, first)
    return first, newest


def _claim(row):
    times = (row.published_at, row.actual_start, row.actual_end)
    if row.quality != "exact":
        return row.kind, row.quality, None, None, None
    return row.kind, row.quality, *(_utc(t) if t is not None else None for t in times)


def snapshot(guidance, notices, as_of):
    """Return the visible state, reason, timing relation and both revision IDs.

    Before receipt, even malformed notice content is invisible. Receipt and
    recording clocks themselves must be aware to establish visibility.
    """
    cutoff = _utc(as_of)
    received, rows = _latest(
        (t, n) for n in notices if (t := _utc(n.received_at)) <= cutoff
    )
    result = dict(state="unavailable", reason=None, relation=None,
                  guidance_revision=None, notice_revision=None)

    def withhold(reason):
        return dict(result, state="withheld", reason=reason)

    start = end = None
    if rows:
        result["notice_revision"] = rows[0].revision
        claims = {_claim(row) for row in rows}
        if len(claims) != 1:
            return withhold("conflicting_notices")
        kind, quality, publication, a, b = claims.pop()
        if publication is not None and publication > received:
            return withhold("publication_after_receipt")
        if kind == "planned":
            result["state"] = "planned"
        elif kind != "confirmed":
            return withhold("unconfirmed_notice")
        elif quality != "exact" or None in (publication, a, b):
            return withhold("imprecise_time")
        elif b < a:
            return withhold("reversed_actual")
        elif b > received:
            return withhold("actual_after_receipt")
        elif b > publication:
            return withhold("actual_after_publication")
        else:
            start, end = a, b

    # A changed target learned at or after the earliest possible restart is late.
    _, plans = _latest(
        (t, g) for g in guidance if (t := _utc(g.recorded_at)) <= cutoff
        and (start is None or t < start)
    )
    if not plans:
        return result if start is None else withhold("no_prior_guidance")
    result["guidance_revision"] = plans[0].revision
    targets = {(_utc(g.target_start), _utc(g.target_end)) for g in plans}
    if len(targets) != 1:
        return withhold("conflicting_guidance")
    left, right = targets.pop()
    if right < left:
        return withhold("reversed_target")
    if start is None:
        return dict(result, state="planned")
    relation = ("earlier" if end < left else "later" if start > right else
                "within_announced_window" if left <= start and end <= right else
                "overlap_indeterminate")
    return dict(result, state="confirmed", relation=relation)


def demo():
    """Synthetic UTC example with a late receipt and a subsequent correction."""
    def at(day, hour=0):
        return datetime(2026, 1, day, hour, tzinfo=timezone.utc)

    guidance = [Guidance(at(1), at(5), at(6))]
    notices = [Notice(at(9, 12), at(2, 11), at(2, 10), at(9, 11)),
               Notice(at(9, 14), at(9, 13), at(2, 10), at(2, 11), revision=2)]
    return [dict(as_of=t.isoformat(), **snapshot(guidance, notices, t))
            for t in (at(9, 11), at(9, 12), at(9, 14))]


if __name__ == "__main__":
    print(json.dumps(demo(), indent=2))
