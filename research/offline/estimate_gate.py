"""Single-consensus quarterly estimates. Integer clocks and fixed-point values."""
from dataclasses import dataclass, fields
from datetime import date


@dataclass(frozen=True)
class Target:
    issuer: str
    fiscal_end: str
    period: str = "quarter"
    basis: str = "adjusted"
    currency: str = "USD"
    scale: str = "cents_per_share_and_sales_millions"
    split_basis: str = "original"

    def problem(self):
        for field in fields(self):
            value = getattr(self, field.name)
            if type(value) is not str or not value.strip() or value != value.strip():
                return "invalid_" + field.name
        if self.period != "quarter":
            return "non_quarterly"
        try:
            if date.fromisoformat(self.fiscal_end).isoformat() != self.fiscal_end:
                return "invalid_fiscal_end"
        except ValueError:
            return "invalid_fiscal_end"
        return None


@dataclass(frozen=True)
class Numbers:
    eps: int
    sales: int

    def valid(self):
        return type(self.eps) is int and type(self.sales) is int


@dataclass(frozen=True)
class Estimate:
    target: Target
    revision: int
    published: int | None
    received: int | None
    values: Numbers | None  # explicit withdrawal


def pick_estimate(target, rows, *, close, release):
    """Freeze at prior close inclusive. A release at that close is ineligible.

    Rows for other targets cannot displace this target. Return a single reason
    for abstention in fixed priority order, independent of delivery order.
    """
    if type(close) is not int or type(release) is not int or close >= release:
        return None, "invalid_release"
    if problem := target.problem():
        return None, problem
    rejected = set()
    candidates = []
    for row in rows:
        if type(row.received) is not int:
            rejected.add("missing_receipt")
        elif row.received > close:
            rejected.add("late_receipt")
        elif type(row.published) is not int or row.published > row.received:
            rejected.add("invalid_publication")
        elif problem := row.target.problem():
            rejected.add(problem)
        elif row.target != target:
            mismatch = next(f.name for f in fields(target)
                            if getattr(row.target, f.name) != getattr(target, f.name))
            rejected.add("mismatch_" + mismatch)
        elif type(row.revision) is not int or row.revision < 1:
            return None, "invalid_revision"
        else:
            candidates.append(row)
    if not candidates:
        return None, min(rejected, default="missing_estimate")
    rev = max(row.revision for row in candidates)
    winners = [row.values for row in candidates if row.revision == rev]
    if any(v is not None and (not isinstance(v, Numbers) or not v.valid()) for v in winners):
        return None, "invalid_values"
    if any(v != winners[0] for v in winners):
        return None, "conflicting_estimate"
    if winners[0] is None:
        return None, "withdrawn"
    return winners[0], None
