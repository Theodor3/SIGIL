"""Offline guidance for a single disruption episode on one integer clock."""


def guidance_asof(rows, facility, unit, *, actual_start, cutoff):
    """Read (facility, unit, revision, known_at, value) rows in any order.

    Return (revision, value), including (revision, None) for withdrawal.
    Return None if unseen. Conflicting winning values raise ValueError.
    """
    if type(cutoff) is not int or type(actual_start) is not int:
        raise ValueError("Expected integer cutoff and actual_start")
    best = None
    conflict = False
    for site, equipment, rev, known, value in rows:
        if (site, equipment) != (facility, unit):
            continue
        if type(known) is not int:
            raise ValueError("Expected integer known_at")
        if not (known <= cutoff and known < actual_start):
            continue
        if type(rev) is not int or rev < 1:
            raise ValueError("Expected a positive integer revision")
        if best is None or rev > best[0]:
            best = (rev, value)
            conflict = False
        elif rev == best[0] and value != best[1]:
            conflict = True
    if conflict:
        raise ValueError("conflicting_guidance")
    return best
