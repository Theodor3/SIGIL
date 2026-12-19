"""Descriptive weighting comparison for one fixed roster of issuer events.

The caller assigns one shock per event before comparing outcomes. A shared
shock can affect many issuers. Equal-shock weighting takes the arithmetic
mean within each shock and then gives each shock one vote. Neither weighting
establishes independence or statistical significance.
"""
from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction
import json


@dataclass(frozen=True)
class Event:
    event_id: str
    cluster_id: str
    excess_bps: int | Fraction | None


def cluster_weights(events):
    """Count each event once. Both means require the full nonempty roster.

    IDs are canonical, case-sensitive strings. Use None for missing outcomes.
    A changed outcome or reassignment requires resolving the conflict upstream.
    This exercise is exploratory at any cluster count.
    """
    seen = {}
    groups = defaultdict(list)
    observed = 0
    for event in events:
        for key in (event.event_id, event.cluster_id):
            if not isinstance(key, str) or not key or key != key.strip():
                raise ValueError("Expected nonblank IDs without surrounding whitespace")
        value = event.excess_bps
        if value is not None and type(value) not in (int, Fraction):
            raise ValueError("Expected integer or fractional basis points, or None")
        if event.event_id in seen:
            if seen[event.event_id] != event:
                raise ValueError("Conflicting event assignment or outcome")
            continue
        seen[event.event_id] = event
        groups[event.cluster_id].append(value)
        observed += value is not None

    complete = [values for values in groups.values() if None not in values]
    row_mean = shock_mean = None
    if seen and observed == len(seen):
        totals = [sum(values, Fraction(0)) for values in complete]
        row_mean = sum(totals) / len(seen)
        shock_mean = sum(total / len(values) for total, values in zip(totals, complete)) / len(groups)
    return dict(n_events=len(seen), n_clusters=len(groups), observed_events=observed,
                complete_clusters=len(complete), row_mean_bps=row_mean,
                equal_shock_mean_bps=shock_mean, exploratory_only=True)


def demo():
    """Fictional ten-event roster with three shocks, ready for JSON display."""
    events = [Event(f"issuer-{i}", "A", 50) for i in range(1, 9)]
    events += [Event("issuer-9", "B", -100), Event("issuer-10", "C", -100)]
    result = cluster_weights(events)
    return {k: float(v) if isinstance(v, Fraction) else v for k, v in result.items()}


if __name__ == "__main__":
    print(json.dumps(demo(), indent=2))
