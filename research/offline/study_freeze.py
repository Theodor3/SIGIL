"""Deterministic, in-memory study specification for the offline earnings fixture."""
from dataclasses import asdict, dataclass
from hashlib import sha256
import json

from research.offline.earnings_fixture import CASH, WINDOW
from research.offline.estimate_gate import Estimate, Numbers, Target


DECISION_OFFSET = 100


@dataclass(frozen=True)
class Study:
    roster: tuple[Target, ...]
    cutoff: int
    frozen_at: int
    first_outcome: int
    estimates: tuple[Estimate, ...] = ()
    missing_range: tuple[int, int] = (-500, 500)
    horizon: int = 5
    cost_bps: int = 0  # total round trip on entry notional, charged at exit
    max_age_ms: int = 2000
    decision_offset: int = DECISION_OFFSET

    def __post_init__(self):
        if type(self.roster) is not tuple or not self.roster or any(
            type(target) is not Target or target.problem() for target in self.roster
        ):
            raise ValueError("Require a nonempty immutable roster of quarterly targets")
        keys = {(t.issuer, t.fiscal_end) for t in self.roster}
        if len(keys) != len(self.roster):
            raise ValueError("Duplicate issuer-quarter")
        if any(type(t) is not int for t in (
            self.cutoff, self.frozen_at, self.first_outcome, self.horizon,
            self.cost_bps, self.max_age_ms, self.decision_offset
        )):
            raise ValueError("Expected integer study parameters")
        if not self.cutoff <= self.frozen_at < self.first_outcome <= self.cutoff + self.decision_offset:
            raise ValueError("Study must be frozen before outcomes")
        if self.horizon <= 0 or self.cost_bps < 0 or self.max_age_ms < 0:
            raise ValueError("Invalid horizon, cost or freshness limit")
        if (type(self.missing_range) is not tuple or len(self.missing_range) != 2
                or any(type(x) is not int for x in self.missing_range)
                or self.missing_range[0] > self.missing_range[1]):
            raise ValueError("Invalid missing-leg sensitivity range")
        if type(self.estimates) is not tuple:
            raise ValueError("Expected frozen estimates")
        for row in self.estimates:
            if (type(row) is not Estimate or row.target not in self.roster
                    or type(row.received) is not int or row.received > self.cutoff
                    or type(row.published) is not int or row.published > row.received
                    or type(row.revision) is not int or row.revision < 1
                    or (row.values is not None and
                        (type(row.values) is not Numbers or not row.values.valid()))):
                raise ValueError("Invalid or unavailable estimate in frozen inputs")

    def digest(self):
        payload = dict(**asdict(self), protocol="eps_and_sales_minus_eps_v1",
                       benchmark="SPY", slot_cents=CASH, window_seconds=WINDOW)
        # Roster order identifies slots. The same estimate tape may arrive reordered.
        payload["estimates"] = sorted({json.dumps(row, sort_keys=True)
                                       for row in payload["estimates"]})
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
        return sha256(canonical.encode()).hexdigest()

    def exceptions(self, arrivals, proposed_horizon):
        """Report proposed deviations without applying them or restarting the study."""
        result = []
        for target, received in arrivals:
            if type(received) is not int or received > self.cutoff:
                result.append(("late_or_undated", target.issuer))
            elif target not in self.roster:
                result.append(("outside_roster", target.issuer))
        if proposed_horizon != self.horizon:
            result.append(("horizon_change", proposed_horizon))
        return tuple(result)
