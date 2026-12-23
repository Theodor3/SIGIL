"""One fail-closed replay path for generated, published and executable targets."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from math import isfinite

from api.model import signal_scope
from api.model.portfolio import PortfolioConstraints
from api.model.score_snapshot import read_run_scores
from api.model.scorer import ScoredTicker, score_universe
from api.regime.models import RegimeSnapshot
from api.signals.base import SignalOutput


class UnsafePortfolioRun(ValueError):
    """There is no portfolio decision. An empty allocation would be misleading."""


@dataclass(frozen=True)
class PortfolioInputs:
    run_id: str
    watch: frozenset[str]
    scored: list[ScoredTicker]
    candidates: list[str]
    regime: RegimeSnapshot
    captured_watch: frozenset[str] = frozenset()


def replay(run, predictions, watch, weights, regime):
    if run.status != "completed" or not predictions:
        raise UnsafePortfolioRun("No completed run with legacy predictions")
    rows, status = read_run_scores(run)
    if status not in ("saved", "legacy_unavailable"):
        raise UnsafePortfolioRun("Invalid or unavailable run snapshot")
    archive = (run.score_snapshot or {}).get("horizons")
    if archive and (archive["groups"] or archive["rejected"]):
        raise UnsafePortfolioRun("Run contains scoped or rejected research signals")

    # Current policies may veto an old run, never delete a subset of its
    # evidence. Rows predating score snapshots remain readable as legacy data.
    policies = signal_scope.policies()
    captured_watch = set()
    outputs = {}
    for pred in predictions:
        if pred.run_id != run.id or pred.signal_name in policies:
            raise UnsafePortfolioRun("Prediction identity or scope changed since capture")
        metadata = pred.metadata_ or {}
        provenance = metadata.get("_sigil_provenance", {})
        mode = provenance.get("portfolio_mode")
        if provenance.get("watchlist_only"):
            captured_watch.add(pred.ticker)
        if mode is not None and (mode != "legacy" or archive is None):
            raise UnsafePortfolioRun("Research or incomplete run cannot drive a portfolio")
        outputs.setdefault(pred.signal_name, []).append(
            SignalOutput(ticker=pred.ticker, score=pred.score,
                         confidence=pred.confidence, metadata=metadata)
        )
    scored = score_universe(outputs, weights, regime)
    if status == "saved":
        fields = ("ticker", "final_score", "confidence", "signal_scores", "eligible")
        if len(scored) != len(rows) or any(
            row["gate_flags"].get("research_only")
            or any(row[k] != getattr(score, k) for k in fields)
            for row, score in zip(rows, scored)
        ):
            raise UnsafePortfolioRun("Replayed predictions no longer match the saved decision")

    scored = [s for s in scored if s.ticker not in watch and s.ticker not in captured_watch]
    # Same ordering as target_weights: gate, then truncate.
    candidates = [s.ticker for s in scored if s.eligible and s.final_score > 0]
    if not candidates:
        raise UnsafePortfolioRun("No eligible legacy candidates after watchlist exclusions")
    return PortfolioInputs(run.id, frozenset(watch), scored,
                           candidates[:PortfolioConstraints().max_positions], regime,
                           captured_watch=frozenset(captured_watch))


async def latest_run(db):
    from sqlalchemy import select
    from api.db.models import PipelineRun

    result = await db.execute(
        select(PipelineRun).execution_options(populate_existing=True)
        .order_by(PipelineRun.started_at.desc(), PipelineRun.id.desc()).limit(1)
    )
    return result.scalar_one_or_none()


async def load_run_inputs(db, run, watch):
    from sqlalchemy import select
    from api.db.models import SignalPrediction
    from api.regime.detector import policy_for
    from api.signals.registry import get_registry

    if run is None or run.status != "completed":
        raise UnsafePortfolioRun("Latest pipeline run is not complete")
    result = await db.execute(
        select(SignalPrediction).where(SignalPrediction.run_id == run.id)
    )
    regime_id = run.regime_id or "risk_on"
    exposure, tilts = policy_for(regime_id)
    regime = RegimeSnapshot(
        as_of_date=date.today(), regime_id=regime_id,
        confidence=run.regime_confidence or 0.5,
        recommended_gross_exposure=exposure, factor_tilts=tilts,
    )
    weights = {s.name: s.default_weight for s in get_registry().values()}
    return replay(run, result.scalars().all(), watch, weights, regime)


async def strict_watchlist(db):
    """A missing watchlist is not permission to trade research symbols."""
    from sqlalchemy import select
    from api.db.models import WatchlistTicker

    try:
        result = await db.execute(select(WatchlistTicker.ticker))
        return set(result.scalars().all())
    except Exception as exc:
        raise UnsafePortfolioRun("Watchlist could not be verified") from exc


def require_fresh(run, *, max_hours=None, now=None):
    """Use the actual decision time, or the UTC completion of a pre-snapshot run."""
    if run is None or run.status != "completed":
        raise UnsafePortfolioRun("Latest pipeline run is not complete")
    if max_hours is None:
        from api.config.settings import settings
        max_hours = settings.agent_stale_after_hours
    now = now or datetime.now(timezone.utc)
    try:
        if run.score_snapshot is None:
            timestamp = run.finished_at
            if isinstance(timestamp, datetime) and timestamp.tzinfo is None:
                # PipelineRun.finished_at is written as UTC without an offset.
                timestamp = timestamp.replace(tzinfo=timezone.utc)
        else:
            timestamp = run.score_snapshot.get("decision_at")
        age = (now - signal_scope.instant(timestamp)).total_seconds() / 3600
    except (AttributeError, TypeError, ValueError, OverflowError) as exc:
        raise UnsafePortfolioRun("Missing or invalid decision time") from exc
    if not isfinite(max_hours) or not 0 <= age < max_hours:
        raise UnsafePortfolioRun("Portfolio decision is stale or in the future")
    return age


async def latest_inputs(db):
    run = await latest_run(db)
    require_fresh(run)
    return await load_run_inputs(db, run, await strict_watchlist(db))


async def still_current(db, inputs):
    """Never switch decisions between preflight and broker actions."""
    try:
        watch = await strict_watchlist(db)
        latest = await latest_run(db)
        require_fresh(latest)
    except UnsafePortfolioRun:
        return False
    return latest.id == inputs.run_id and watch == inputs.watch
