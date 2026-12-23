"""Canonical run-bound scores. Readers never reconstruct old rankings."""
import math
from copy import deepcopy
from dataclasses import asdict
from datetime import datetime
from typing import Literal

from api.model.signal_scope import SignalScope, Unit, instant
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class SavedScore(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)
    rank: int = Field(ge=1)
    ticker: str = Field(min_length=1)
    final_score: float
    confidence: float = Field(ge=0, le=1)
    signal_scores: dict[str, float]
    eligible: bool
    gate_flags: dict[str, bool]
    sector: str
    market_cap: float | None = None


class SignalClock(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    name: str = Field(min_length=1)
    ticker: str = Field(min_length=1)
    available_at: str
    expires_at: str


class HorizonGroup(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    unit: Unit
    count: int = Field(ge=1)
    rows: list[SavedScore] = Field(min_length=1)
    signals: list[SignalClock] = Field(min_length=1)


class HorizonArchive(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    groups: list[HorizonGroup]
    rejected: dict[str, int]

    def check(self, decision_at):
        decision = instant(decision_at)
        if any(v < 0 for v in self.rejected.values()):
            raise ValueError("Invalid rejection count")
        keys = {(g.unit, g.count) for g in self.groups}
        if len(keys) != len(self.groups):
            raise ValueError("Duplicate horizon")
        for group in self.groups:
            check_order(group.rows)
            SignalScope(group.unit, group.count, tuple(row.ticker for row in group.rows))
            expected = set()
            for row in group.rows:
                if (row.eligible or not row.gate_flags.get("research_only")
                        or not row.gate_flags.get("signal_evidence") or not row.signal_scores):
                    raise ValueError("Invalid research row")
                expected.update((row.ticker, name) for name in row.signal_scores)
            actual = {(clock.ticker, clock.name) for clock in group.signals}
            if actual != expected or len(actual) != len(group.signals):
                raise ValueError("Missing or duplicate research signal clock")
            for clock in group.signals:
                if not instant(clock.available_at) <= decision < instant(clock.expires_at):
                    raise ValueError("Research signal outside decision time")


def check_order(rows):
    if [r.rank for r in rows] != list(range(1, len(rows) + 1)):
        raise ValueError("Contiguous ranks required")
    if len({r.ticker for r in rows}) != len(rows):
        raise ValueError("Duplicate ticker")
    if any(a.final_score < b.final_score for a, b in zip(rows, rows[1:])):
        raise ValueError("Descending scores required")


class ScoreSnapshot(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)
    schema_version: Literal[1]
    scoring_method: Literal["confidence_weighted_regime_v1"]
    run_id: str
    decision_at: str
    rows: list[SavedScore]
    horizons: HorizonArchive | None = None

    @field_validator('decision_at')
    @classmethod
    def aware_decision(cls, value):
        stamp = datetime.fromisoformat(value)
        if stamp.tzinfo is None or stamp.utcoffset() is None:
            raise ValueError('Timezone required')
        return value

    @model_validator(mode='after')
    def ordered_unique_rows(self):
        check_order(self.rows)
        if self.horizons is not None:
            self.horizons.check(self.decision_at)
        return self


def _score_rows(scored, fundamentals):
    rows = []
    for rank, score in enumerate(scored, 1):
        fund = fundamentals.get(score.ticker, {})
        market_cap = fund.get('market_cap')
        if not isinstance(market_cap, (int, float)) or isinstance(market_cap, bool):
            market_cap = None
        elif not math.isfinite(market_cap):
            market_cap = None
        sector = fund.get('sector')
        rows.append({**asdict(score), 'rank': rank,
                     'sector': sector if isinstance(sector, str) else '',
                     'market_cap': market_cap})
    return rows


def _build_score_snapshot(run_id, scored, fundamentals, decision_at, *, routed=None, rankings=None):
    """Store outputs, never recompute a score in the reader."""
    extra = {}
    if routed is not None:
        groups = []
        rejected = dict(routed.rejected)
        for (unit, count), signals in sorted(routed.groups.items()):
            ranked = rankings[(unit, count)]
            kept = {(row.ticker, name) for row in ranked for name in row.signal_scores}
            clocks = []
            for name, values in sorted(signals.items()):
                for out in values:
                    if (out.ticker, name) not in kept:
                        rejected["no_weight"] = rejected.get("no_weight", 0) + 1
                        continue
                    clocks.append({"name": name, "ticker": out.ticker,
                                   "available_at": instant(out.available_at).isoformat(),
                                   "expires_at": instant(out.expires_at).isoformat()})
            if ranked:
                groups.append({"unit": unit, "count": count, "signals": clocks,
                               "rows": _score_rows(ranked, fundamentals)})
        extra["horizons"] = {"groups": groups, "rejected": rejected}
    return ScoreSnapshot(schema_version=1, scoring_method="confidence_weighted_regime_v1",
                         run_id=run_id, decision_at=decision_at,
                         rows=_score_rows(scored, fundamentals), **extra).model_dump(exclude_unset=True)


def read_run_scores(run):
    """Return a validated copy and explicit missing/invalid provenance state."""
    if run is None:
        return [], 'no_run'
    if run.score_snapshot is None:
        return [], 'legacy_unavailable'
    if run.score_snapshot == {"schema_version": 1, "status": "serialization_unavailable"}:
        return [], "serialization_unavailable"
    try:
        snapshot = ScoreSnapshot.model_validate(run.score_snapshot)
        if snapshot.run_id != run.id:
            raise ValueError('Run identity mismatch')
        return [row.model_dump() for row in snapshot.rows], 'saved'
    except (TypeError, ValueError, OverflowError):
        return [], 'invalid_snapshot'


def read_run_horizons(run):
    """Read only the validated, run-bound decision, never the current weight file."""
    _, status = read_run_scores(run)
    raw = run.score_snapshot if status == "saved" else {}
    archive = deepcopy(raw.get("horizons"))
    if status == "saved" and archive is None:
        status = "unscoped"
    return {"run_id": run.id if run else None, "decision_at": raw.get("decision_at"),
            "score_status": status, "groups": archive["groups"] if archive else [],
            "rejected": archive["rejected"] if archive else {}}


def build_score_snapshot(run_id, scored, fundamentals, decision_at, *, routed=None, rankings=None):
    """Best-effort display capture: never mutate scores or fail a completed pipeline."""
    try:
        snapshot = _build_score_snapshot(run_id, scored, fundamentals, decision_at,
                                         routed=routed, rankings=rankings)
        # Exercise the same JSON boundary used for persistence, before DB commit.
        import json
        return json.loads(json.dumps(snapshot, allow_nan=False))
    except Exception:
        return {"schema_version": 1, "status": "serialization_unavailable"}
