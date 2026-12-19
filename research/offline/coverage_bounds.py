"""Offline coverage sensitivity for a fixed eligible roster of disjoint groups.

The post-stratified estimate assumes each group's observed mean represents
that group's missing outcomes. The bounds only assume a prespecified range
for each missing outcome. Neither calculation creates individual returns.
"""
from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction
import json


@dataclass(frozen=True)
class Stratum:
    group: str
    eligible: int
    observed: int
    observed_sum_bps: int | float | Decimal | Fraction


def _bps(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal, Fraction)):
        raise ValueError("Basis points must be finite numbers")
    try:
        # Treat a float as its displayed decimal value, avoiding binary fractions.
        return Fraction(str(value) if isinstance(value, float) else value)
    except (ValueError, OverflowError) as exc:
        raise ValueError("Basis points must be finite numbers") from exc


def coverage_bounds(strata, floor_bps, ceiling_bps):
    """Return exact means and conditional bounds in bps, plus roster counts.

    Each named stratum must contain at least one eligible member. With no
    observations the accepted mean is undefined. A single unobserved stratum
    makes the post-stratified mean undefined. Both cases use None.
    """
    floor, ceiling = _bps(floor_bps), _bps(ceiling_bps)
    if floor > ceiling:
        raise ValueError("Missing-outcome floor exceeds ceiling")

    eligible = observed = 0
    total = weighted = Fraction(0)
    missing_by_group = {}
    for row in strata:
        if not isinstance(row.group, str) or not row.group.strip():
            raise ValueError("Group name required")
        name = row.group.strip()
        if name in missing_by_group:
            raise ValueError("Duplicate group")
        n, k = row.eligible, row.observed
        if type(n) is not int or type(k) is not int or n <= 0 or not 0 <= k <= n:
            raise ValueError("Expected integer counts with eligible > 0 and 0 <= observed <= eligible")
        subtotal = _bps(row.observed_sum_bps)
        if k == 0 and subtotal != 0:
            raise ValueError("Observed sum must be zero without observations")
        eligible += n
        observed += k
        total += subtotal
        missing_by_group[name] = n - k
        if not k:
            weighted = None
        elif weighted is not None:
            weighted += n * subtotal / k

    if not eligible:
        raise ValueError("Empty eligible roster")
    missing = eligible - observed
    return {
        "eligible": eligible,
        "observed": observed,
        "missing": missing,
        "missing_by_group": missing_by_group,
        "accepted_mean_bps": total / observed if observed else None,
        "post_stratified_mean_bps": weighted / eligible if weighted is not None else None,
        "lower_bps": (total + missing * floor) / eligible,
        "upper_bps": (total + missing * ceiling) / eligible,
    }


def demo():
    """Fictional 100-member roster. Convert fractions only for JSON display."""
    rows = [Stratum("large", 60, 54, 5400), Stratum("small", 40, 10, 3000)]
    assumptions = dict(floor_bps=-500, ceiling_bps=500)
    result = coverage_bounds(rows, **assumptions)
    return {**assumptions, **{k: float(v) if isinstance(v, Fraction) else v
                              for k, v in result.items()}}


if __name__ == "__main__":
    print(json.dumps(demo(), indent=2))
