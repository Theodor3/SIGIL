"""Synthetic, isolated regressions for replay and pre-cancellation checks."""
import asyncio
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from api.model import portfolio_inputs as guard, scorer, signal_scope
from api.model.score_snapshot import build_score_snapshot
from api.signals.base import SignalOutput, SignalScope


NOW = datetime(2026, 12, 22, 15, tzinfo=timezone.utc)
REGIME = SimpleNamespace(factor_tilts={})
WEIGHTS = {"ordinary": 1.0, "event": 1.0}


def run_fixture(*, research=False, rejected=False):
    outputs = {"ordinary": [SignalOutput("AAA", .80, .90)]}
    if research or rejected:
        outputs["event"] = [SignalOutput(
            "HELD", .75, .85, scope=SignalScope("minute", 5, ("HELD",)),
            available_at=NOW - timedelta(minutes=1),
            expires_at=NOW if rejected else NOW + timedelta(minutes=4),
        )]
    routed = signal_scope.route_outputs(outputs, NOW, ["AAA", "HELD"])
    daily = scorer.score_universe(routed.legacy, WEIGHTS, REGIME)
    groups = scorer.research_rankings(routed, WEIGHTS, REGIME)
    data = build_score_snapshot("a", daily, {}, NOW.isoformat(), routed=routed, rankings=groups)
    run = SimpleNamespace(id="a", status="completed", score_snapshot=data,
                          finished_at=NOW.replace(tzinfo=None))
    pred = SimpleNamespace(run_id="a", signal_name="ordinary", ticker="AAA",
                           score=.80, confidence=.90, metadata_={})
    return run, pred


def replay(run, preds, watch=()):
    return guard.replay(run, preds, set(watch), WEIGHTS, REGIME)


@pytest.mark.parametrize("rejected", [True, False])
def test_mixed_run_blocks_even_when_the_legacy_subset_is_viable(rejected):
    run, pred = run_fixture(research=True, rejected=rejected)
    with pytest.raises(guard.UnsafePortfolioRun, match="scoped or rejected"):
        replay(run, [pred])
    with pytest.raises(guard.UnsafePortfolioRun):
        replay(run, [])


def test_legacy_compatibility_and_scope_change(monkeypatch):
    run, pred = run_fixture()
    assert replay(run, [pred]).candidates == ["AAA"]
    snapshot = run.score_snapshot
    run.score_snapshot = None
    assert replay(run, [pred]).candidates == ["AAA"]
    monkeypatch.setattr(signal_scope, "policies",
                        lambda: {"ordinary": SignalScope("session", 1)})
    for saved in (None, snapshot):
        run.score_snapshot = saved
        with pytest.raises(guard.UnsafePortfolioRun, match="scope changed"):
            replay(run, [pred])


def test_watchlist_exclusions_survive_removal_and_read_failure():
    run, pred = run_fixture()
    with pytest.raises(guard.UnsafePortfolioRun, match="eligible"):
        replay(run, [pred], ["AAA"])
    pred.metadata_ = {"_sigil_provenance": {"portfolio_mode": "legacy", "watchlist_only": True}}
    with pytest.raises(guard.UnsafePortfolioRun, match="eligible"):
        replay(run, [pred])
    db = SimpleNamespace(execute=AsyncMock(side_effect=RuntimeError("unavailable")))
    with pytest.raises(guard.UnsafePortfolioRun, match="Watchlist"):
        asyncio.run(guard.strict_watchlist(db))


def test_missing_predictions_invalid_archive_and_replay_drift_block():
    run, pred = run_fixture()
    with pytest.raises(guard.UnsafePortfolioRun):
        replay(run, [])
    pred.score = .01
    with pytest.raises(guard.UnsafePortfolioRun, match="saved decision"):
        replay(run, [pred])
    pred.score = .80
    run.score_snapshot["horizons"]["groups"].append({})
    with pytest.raises(guard.UnsafePortfolioRun, match="snapshot"):
        replay(run, [pred])
    run.score_snapshot = None
    pred.metadata_ = {"_sigil_provenance": {"portfolio_mode": "research_only"}}
    with pytest.raises(guard.UnsafePortfolioRun):
        replay(run, [pred])


def test_gate_precedes_top_twenty_cutoff():
    run, pred = run_fixture()
    run.score_snapshot = None
    low = [SimpleNamespace(**{**vars(pred), "ticker": f"X{i}", "score": .95,
                              "confidence": .10}) for i in range(25)]
    assert replay(run, low + [pred]).candidates == ["AAA"]


@pytest.mark.parametrize("hours", [0, -1, float("nan"), float("inf")])
def test_invalid_age_limits_refuse(hours):
    run, _ = run_fixture()
    with pytest.raises(guard.UnsafePortfolioRun):
        guard.require_fresh(run, max_hours=hours, now=NOW)


def test_expiry_future_failed_and_legacy_freshness():
    run, _ = run_fixture()
    for snapshot in (run.score_snapshot, None):
        run.score_snapshot = snapshot
        assert guard.require_fresh(run, max_hours=48, now=NOW) == 0
        for age in (-1, 48, 49):
            with pytest.raises(guard.UnsafePortfolioRun):
                guard.require_fresh(run, max_hours=48, now=NOW + timedelta(hours=age))
    run.finished_at = None
    with pytest.raises(guard.UnsafePortfolioRun):
        guard.require_fresh(run, max_hours=48, now=NOW)
    for status in ("failed", "running"):
        run.status = status
        with pytest.raises(guard.UnsafePortfolioRun):
            guard.require_fresh(run, max_hours=48, now=NOW)


def test_rejection_never_cancels_or_submits(monkeypatch):
    from api.routes import portfolio

    broker = SimpleNamespace(cancel_all_orders=AsyncMock(), submit_order=AsyncMock())
    monkeypatch.setattr(portfolio, "_broker", broker)
    monkeypatch.setattr(portfolio, "settings", SimpleNamespace(require_market_hours=False))
    monkeypatch.setattr(portfolio, "set_state", AsyncMock())
    monkeypatch.setattr(portfolio, "latest_inputs", AsyncMock(
        side_effect=guard.UnsafePortfolioRun("mixed")))
    db = object()
    for entry in (portfolio.execute_targets, portfolio.rebalance_execute):
        reply = asyncio.run(entry(db))
        assert reply["skipped_reason"] == "unsafe_targets" and reply["orders"] == []
    assert asyncio.run(portfolio.generate_targets(db))["targets"] == []
    assert asyncio.run(portfolio._build_rebalance_inputs(db)) == (None, "mixed")
    broker.cancel_all_orders.assert_not_awaited()
    broker.submit_order.assert_not_awaited()
    portfolio.set_state.assert_not_awaited()


@pytest.mark.parametrize("captured", [False, True])
def test_excluding_a_held_research_symbol_cannot_force_an_exit(monkeypatch, captured):
    from api.routes import portfolio

    run, pred = run_fixture()
    held = SimpleNamespace(**{**vars(pred), "ticker": "HELD", "metadata_": {
        "_sigil_provenance": {"portfolio_mode": "legacy", "watchlist_only": captured},
    }})
    routed = signal_scope.route_outputs({
        "ordinary": [SignalOutput(t, .80, .90) for t in ("AAA", "HELD")],
    }, NOW, ["AAA", "HELD"])
    daily = scorer.score_universe(routed.legacy, WEIGHTS, REGIME)
    run.score_snapshot = build_score_snapshot(
        "a", daily, {}, NOW.isoformat(), routed=routed, rankings={})
    inputs = replay(run, [pred, held], [] if captured else ["HELD"])
    assert inputs.candidates == ["AAA"]
    broker = SimpleNamespace(
        get_account=AsyncMock(return_value=SimpleNamespace(
            equity=10000, portfolio_value=10000, cash=5000)),
        get_positions=AsyncMock(return_value=[SimpleNamespace(ticker="HELD")]),
        get_quotes=AsyncMock(), cancel_all_orders=AsyncMock(), submit_order=AsyncMock(),
    )
    monkeypatch.setattr(portfolio, "latest_inputs", AsyncMock(return_value=inputs))
    monkeypatch.setattr(portfolio, "_broker", broker)
    monkeypatch.setattr(portfolio, "settings", SimpleNamespace(require_market_hours=False))
    reply = asyncio.run(portfolio.rebalance_execute(object()))
    assert reply["skipped_reason"] == "unsafe_targets" and "watchlist" in reply["error"]
    broker.get_quotes.assert_not_awaited()
    broker.cancel_all_orders.assert_not_awaited()
    broker.submit_order.assert_not_awaited()


@pytest.mark.parametrize("field,value", [
    ("equity", -100), ("equity", float("nan")), ("portfolio_value", 0), ("cash", float("inf")),
])
def test_unusable_account_cannot_pass_preflight(monkeypatch, field, value):
    from api.routes import portfolio

    run, pred = run_fixture()
    inputs = replay(run, [pred])
    account = SimpleNamespace(equity=10000, portfolio_value=10000, cash=5000)
    setattr(account, field, value)
    broker = SimpleNamespace(get_account=AsyncMock(return_value=account),
                             cancel_all_orders=AsyncMock(), submit_order=AsyncMock())
    monkeypatch.setattr(portfolio, "latest_inputs", AsyncMock(return_value=inputs))
    monkeypatch.setattr(portfolio, "_broker", broker)
    monkeypatch.setattr(portfolio, "settings", SimpleNamespace(require_market_hours=False))
    reply = asyncio.run(portfolio.rebalance_execute(object()))
    assert reply["skipped_reason"] == "unsafe_targets" and "account" in reply["error"]
    if field == "equity":
        assert asyncio.run(portfolio.generate_targets(object()))["targets"] == []
    broker.cancel_all_orders.assert_not_awaited()
    broker.submit_order.assert_not_awaited()


def test_execution_pins_scheduled_inputs_and_rechecks_before_cancel(monkeypatch):
    from api.routes import portfolio

    run, pred = run_fixture()
    inputs = replay(run, [pred])
    broker = SimpleNamespace(cancel_all_orders=AsyncMock(return_value=1))
    monkeypatch.setattr(portfolio, "_broker", broker)
    monkeypatch.setattr(portfolio, "settings", SimpleNamespace(require_market_hours=False))
    monkeypatch.setattr(portfolio, "_build_rebalance_inputs",
                        AsyncMock(return_value=({"inputs": inputs}, None)))
    monkeypatch.setattr(portfolio, "still_current", AsyncMock(side_effect=[False, True, False]))
    refresh = AsyncMock(return_value=({"inputs": inputs}, None))
    monkeypatch.setattr(portfolio, "_price_rebalance", refresh)
    db = object()
    for expected in (replace(inputs, run_id="new"), replace(inputs, watch=frozenset({"AAA"})), inputs):
        reply = asyncio.run(portfolio._execute_rebalance(db, expected_inputs=expected))
        assert reply["orders"] == [] and reply["skipped_reason"] == "unsafe_targets"
        broker.cancel_all_orders.assert_not_awaited()
    reply = asyncio.run(portfolio.rebalance_execute(db))
    assert reply["orders"] == [] and reply["skipped_reason"] == "unsafe_targets"
    broker.cancel_all_orders.assert_awaited_once()
    refresh.assert_awaited_once_with(db, inputs)


def test_agent_has_no_actionable_fallback_or_implied_cash(monkeypatch):
    from api.routes import agent

    run, _ = run_fixture()
    monkeypatch.setattr(agent, "read_latest_run", AsyncMock(return_value=run))
    monkeypatch.setattr(agent, "require_fresh", lambda _: 0)
    monkeypatch.setattr(agent, "strict_watchlist", AsyncMock(return_value=set()))
    monkeypatch.setattr(agent, "load_run_inputs", AsyncMock(
        side_effect=guard.UnsafePortfolioRun("mixed")))
    monkeypatch.setattr(agent.cache, "get", lambda _: {"actionable": True})
    reply = asyncio.run(agent.get_book(object()))
    assert not reply["actionable"] and not reply["targets"]
    assert reply["target_cash_weight"] is None and reply["changes"] is None
    assert reply["blocks"][0]["code"] == "unsafe_targets"
