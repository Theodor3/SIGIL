"""Fictional quarterly sales. No vendor adapters or trading decisions.

A revision number in this test comes from the issuer, never a vendor's local
sequence. One source is one independent origin, even if it has multiple mirrors.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Report:
    source: str
    uid: str
    revision: int
    sales: int  # USD millions, after checking unit and currency
    received: int  # elapsed ms
    published: int
    issuer: str = "FIX"
    end: str = "2026-09-30"
    period: str = "quarter"
    basis: str = "GAAP"
    currency: str = "USD"
    unit: str = "million"

    def matches(self):
        return (self.issuer, self.end, self.period, self.basis, self.currency, self.unit) == (
            "FIX", "2026-09-30", "quarter", "GAAP", "USD", "million")


def _clean_id(value):
    return type(value) is str and bool(value.strip()) and value == value.strip()


def check(reports, ms):
    """Return the status as of ms. Replays preserve rejected rows in the caller's tape."""
    versions = {}
    rejected = 0
    for row in reports:
        if row.received > ms:
            continue
        if not row.matches():
            rejected += 1
            continue
        # Identities are grouped exactly as given, so a padded copy ("A ") would
        # count as a second origin. Reject padding instead of guessing a match.
        if (not _clean_id(row.source) or not _clean_id(row.uid) or type(row.revision) is not int
                or row.revision < 1 or type(row.sales) is not int
                or not 0 <= row.published <= row.received):
            raise ValueError("Invalid report identity, value or time")
        versions.setdefault((row.source, row.uid), set()).add(
            (row.revision, row.sales, row.published))
    latest = max((v for items in versions.values() for v, _, _ in items), default=None)
    votes = set()
    corrupted = False
    for (source, _), items in versions.items():
        for revision, sales, _ in items:
            if revision == latest:
                corrupted |= len(items) > 1
                votes.add((source, sales))
    amounts = {sales for _, sales in votes}
    if not votes:
        state = "unavailable"
    elif corrupted or len(amounts) > 1:
        state = "disagreement"
    elif len(votes) == 1:
        state = "single"
    else:
        state = "confirmed"
    return {"state": state, "revision": latest, "votes": sorted(votes),
            "confirmed": next(iter(amounts)) if state == "confirmed" else None,
            "conflict": corrupted, "excluded": rejected}


def comparison(releases, duration):
    # Feed A exactly matches the chart. B sees the amendment two seconds later.
    a = [Report("A", uid, rev, value, arrival, pub)
         for rev, (uid, _, pub, arrival, value) in enumerate(
             (r for r in releases if r[1] == "FIX"), 1)]
    tape = a + [
        Report("B", "B1", 1, 124, 73000, 63000),
        Report("A", "D01", 1, 123, 94000, 63000),
        Report("B", "B2", 2, 145, 100000, 95000),
        Report("C", "C1", 1, 130, 103000, 63000),
        Report("D", "D2", 2, 159, 105000, 95000, currency="EUR"),
        Report("B", "B2", 2, 144, 106000, 95000),
    ]
    return [check(tape, t*1000) for t in range(duration+1)]
