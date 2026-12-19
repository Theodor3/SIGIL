"""Synthetic notice labels and point-in-time provider identities."""
from dataclasses import dataclass, replace
import re

from research.offline.origin_quorum import source_quorum


_DAY = r"(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)"
_SUBJECT = r"(?:(?:the )?unit [a-z0-9-]+ )?"
_CLAIMS = {
    "negation": r"(?:restart (?:has not occurred|is not complete|was cancelled)|has not restarted)",
    "forecast": rf"restart (?:is )?(?:expected|planned|scheduled)(?: (?:on |for )?{_DAY})?",
    "completed_restart": rf"(?:restart (?:was |is )?completed|has restarted)(?: (?:on )?{_DAY})?",
    "production_milestone": r"(?:first batch (?:was )?produced|production (?:has )?started)",
}


def restart_claim(text):
    """Match a complete controlled sentence. Unknown or mixed claims abstain."""
    if not isinstance(text, str):
        return "unknown"
    normalized = " ".join(text.casefold().split()).removesuffix(".")
    for label, pattern in _CLAIMS.items():
        if re.fullmatch(_SUBJECT + pattern, normalized):
            return label
    return "unknown"


def labeled_notice(notice, text):
    """Feed the existing facility clock only after the caller identifies the unit."""
    label = restart_claim(text)
    kind = {"completed_restart": "confirmed", "forecast": "planned"}.get(label, label)
    return replace(notice, kind=kind)


@dataclass(frozen=True)
class Alias:
    provider: str
    name: str
    effective: int
    learned: int
    identity: str | None  # None explicitly withdraws a mapping


def alias_map(history, at, cutoff):
    """Resolve names effective at the event using only information known by cutoff.

    A newer effective mapping wins. Corrections to it use the learning clock.
    Equal-key contradictions and withdrawals leave the name unresolved.
    """
    if type(at) is not int or type(cutoff) is not int or at > cutoff:
        raise ValueError("Invalid alias clocks")
    latest = {}
    for row in history:
        if type(row.learned) is not int:
            raise ValueError("Missing alias receipt")
        if row.learned > cutoff:
            continue
        if type(row.effective) is not int:
            raise ValueError("Invalid effective date")
        if row.effective > at:
            continue
        key = row.provider, row.name
        names = key if row.identity is None else (*key, row.identity)
        for value in names:
            if type(value) is not str or not value.strip() or value != value.strip():
                raise ValueError("Invalid alias or identity")
        rank = row.effective, row.learned
        if key not in latest or rank > latest[key][0]:
            latest[key] = rank, row.identity
        elif rank == latest[key][0] and row.identity != latest[key][1]:
            latest[key] = rank, None
    return {key: identity for key, (_, identity) in latest.items() if identity is not None}


def notice_origins(rows, history, event, cutoff):
    """One event and metric. Never discard a newer unresolved origin to revive a vote."""
    names = alias_map(history, event, cutoff)
    visible = []
    for row in rows:
        if type(row.get("received")) is not int:
            raise ValueError("Missing notice receipt")
        if row["received"] > cutoff:
            continue
        if type(row.get("rev")) is not int or row["rev"] < 1:
            raise ValueError("Invalid revision")
        visible.append(row)
    rev = max((row["rev"] for row in visible), default=None)
    resolved = []
    for row in visible:
        if row["rev"] != rev:
            continue
        origin = names.get((row["distributor"], row["origin"]))
        if origin is None:
            return dict(state="unmapped", revision=rev, n_origins=None, value=None)
        resolved.append(dict(row, origin=origin))
    return source_quorum(resolved, cutoff)
