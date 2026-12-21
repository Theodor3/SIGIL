"""Offline agreement check for one synthetic fact on an append-only tape.

Inputs must already describe the same issuer, period, units and metric. The
issuer assigns revisions. Origin identifies an independent source across all
of its distributors. Callers supply canonical, case-sensitive origin IDs.
UIDs are scoped to an origin and revision, so a correction may reuse a UID.
"""
import json


def source_quorum(rows, cutoff):
    """Require two origins and one unanimous value at the newest visible revision.

    Receipt and cutoff use the same integer clock. Preserve every distinct
    claim, including rewrites of one UID. Neither a mirror nor another UID
    creates an independent origin. No value is released without confirmation.
    """
    if type(cutoff) is not int:
        raise ValueError("Expected an integer cutoff")
    revision = None
    origins, values = set(), set()
    for row in rows:
        if not isinstance(row, dict) or type(row.get("received")) is not int:
            raise ValueError("Expected a row with an integer receipt")
        if row["received"] > cutoff:
            continue
        for key in ("origin", "distributor", "uid"):
            if not isinstance(row.get(key), str) or not row[key].strip():
                raise ValueError(f"Expected a nonblank {key}")
        rev, value = row.get("rev"), row.get("value")
        if type(rev) is not int or rev < 1 or type(value) is not int:
            raise ValueError("Expected a positive integer revision and an integer value")

        if revision is None or rev > revision:
            revision = rev
            origins.clear()
            values.clear()
        if rev == revision:
            origins.add(row["origin"].strip())
            values.add(value)

    if not origins:
        state = "unseen"
    elif len(values) > 1:
        state = "disputed"
    elif len(origins) == 1:
        state = "single"
    else:
        state = "confirmed"
    return dict(state=state, revision=revision, n_origins=len(origins),
                value=next(iter(values)) if state == "confirmed" else None)


def demo():
    """Replay fictional reports on an elapsed-seconds clock."""
    events = [
        (10, "A reports", "A", "wire", "A1", 1, 124),
        (12, "A mirrored", "A", "mirror", "A1", 1, 124),
        (15, "B agrees", "B", "wire", "B1", 1, 124),
        (20, "B reports correction", "B", "wire", "B2", 2, 145),
        (22, "C delivers old revision", "C", "wire", "C1", 1, 124),
        (25, "A agrees with correction", "A", "wire", "A2", 2, 145),
        (30, "B rewrites B2", "B", "wire", "B2", 2, 144),
    ]
    rows = [dict(received=t, origin=o, distributor=d, uid=u, rev=r, value=v)
            for t, _, o, d, u, r, v in events]
    cutoffs = [(0, "Before receipt")] + [(t, event) for t, event, *_ in events]
    return [dict(cutoff=t, event=event, **source_quorum(rows, t)) for t, event in cutoffs]


if __name__ == "__main__":
    print(json.dumps(demo(), indent=2))
