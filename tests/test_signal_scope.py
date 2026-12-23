"""Synthetic inputs only. Run in the isolated API test environment."""

import asyncio
import json
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from api.model import scorer, signal_scope
from api.model.score_snapshot import build_score_snapshot, read_run_horizons, read_run_scores
from api.model.signal_scope import SignalScope, route_outputs
from api.signals.base import SignalOutput

DECISION = datetime(2026, 1, 6, 15, tzinfo=timezone.utc)
LATER = DECISION + timedelta(minutes=5)
FIVE = SignalScope("minute", 5, ("AAA",))
REGIME = SimpleNamespace(factor_tilts={})


def sample(ticker="AAA", scope=FIVE):
    return SignalOutput(ticker, .9, .8, scope=scope, available_at=DECISION, expires_at=LATER)


def route(*rows):
    return route_outputs({"event": list(rows)}, DECISION, ["AAA", "BBB"])


def packet():
    routed = route(sample(), sample("BBB"), sample(scope=SignalScope("session", 5)))
    groups = scorer.research_rankings(routed, {"event": 1}, REGIME)
    return build_score_snapshot("abc", [], {}, DECISION.isoformat(), routed=routed, rankings=groups)


@pytest.mark.parametrize("unit,count,tickers", [
    ("minute", True, None), ("second", 5, None), ("session", 0, None),
    ("session", 1, []), ("calendar_day", 5, ()), ("calendar_day", 1, ("AAA", "AAA")),
    ("session", 5, ("aaa",)), ("session", 5, ("*",)),
])
def test_invalid_scope(unit, count, tickers):
    with pytest.raises(ValueError):
        SignalScope(unit, count, tickers)


def test_explicit_scope_and_legacy_never_mix():
    scoped = [sample(), sample("BBB"), sample("CCC", SignalScope("session", 1)),
              sample(scope=SignalScope("session", 5)),
              sample(scope=SignalScope("session", 20)),
              sample(scope=SignalScope("calendar_day", 5))]
    inputs = {"event": scoped, "ordinary": [SignalOutput("BBB", .3, .75)]}
    weights = {"event": 1, "ordinary": 1}
    routed = route_outputs(inputs, DECISION, ["AAA", "BBB"])
    assert set(routed.legacy) == {"ordinary"}
    assert routed.rejected == {"out_of_scope": 2}
    assert set(routed.groups) == {("session", 5), ("session", 20), ("minute", 5), ("calendar_day", 5)}
    daily = scorer.score_universe(inputs, weights, REGIME)
    assert daily == scorer.score_universe(routed.legacy, weights, REGIME)
    assert [(r.ticker, r.final_score) for r in daily] == [("BBB", .3)]
    for rows in scorer.research_rankings(routed, weights, REGIME).values():
        assert len(rows) == 1
        assert rows[0].ticker == "AAA" and rows[0].final_score == .9
        assert rows[0].gate_flags["research_only"] and not rows[0].eligible


def test_clocks_are_explicit_and_half_open():
    now_local = DECISION.astimezone(timezone(-timedelta(hours=5)))
    assert route(replace(sample(), available_at=now_local)).groups
    with pytest.raises(ValueError):
        route_outputs({}, now_local.replace(tzinfo=None), [])
    for field, value, reason in [
        ("available_at", None, "invalid_time"),
        ("available_at", DECISION.replace(tzinfo=None), "invalid_time"),
        ("expires_at", LATER.replace(tzinfo=None), "invalid_time"),
        ("available_at", DECISION + timedelta(microseconds=1), "not_yet_available"),
        ("expires_at", DECISION, "invalid_window"),
        ("score", float("nan"), "invalid_evidence"),
        ("confidence", 0, "invalid_evidence"),
    ]:
        result = route(replace(sample(), **{field: value}))
        assert not result.groups and not result.legacy and result.rejected == {reason: 1}
    assert route_outputs({"event": [sample()]}, LATER, ["AAA"]).rejected == {"expired": 1}


@pytest.mark.parametrize("reverse", [False, True])
def test_ambiguous_updates_do_not_resurrect_prior_scores(reverse):
    prior = replace(sample(), available_at=DECISION - timedelta(minutes=4))
    expired = replace(sample(), available_at=DECISION - timedelta(minutes=1), expires_at=DECISION)
    for update in (sample(), expired, replace(sample(), score=None),
                   replace(sample(), expires_at=None), replace(sample(), available_at=None)):
        result = route(*([prior, update][::-1] if reverse else [prior, update]))
        assert not result.legacy and not result.groups
        assert result.rejected["duplicate"] >= 1
        assert sum(result.rejected.values()) == 2
    future = replace(sample(), score=.1, available_at=DECISION + timedelta(seconds=1))
    result = route(*([prior, future][::-1] if reverse else [prior, future]))
    assert result.groups[("minute", 5)]["event"] == [prior]
    assert result.rejected == {"not_yet_available": 1}


def test_config_and_output_restrictions_intersect(monkeypatch):
    monkeypatch.setattr(signal_scope, "policies", lambda: {"event": FIVE})
    assert signal_scope.scope_meta("event") == {
        "unit": "minute", "count": 5, "tickers": ["AAA"], "mode": "research"}
    assert signal_scope.scope_meta("other")["mode"] == "legacy"
    assert route(sample(scope=None)).groups
    assert route(sample("BBB", SignalScope("minute", 5))).rejected == {"out_of_scope": 1}
    assert route(sample("AAA", SignalScope("minute", 5, ("BBB",)))).rejected == {"out_of_scope": 1}
    assert route(sample(scope=SignalScope("session", 5))).rejected == {"wrong_horizon": 1}
    old = SignalOutput("AAA", .9, .8)
    assert route(old).rejected == {"invalid_time": 1}
    assert scorer.score_universe({"event": [old]}, {"event": 1}, REGIME) == []


def test_unmarked_row_never_escapes_a_scoped_batch():
    old = SignalOutput("BBB", .9, .8)
    assert route(old, sample()).rejected == {"invalid_scope": 1}
    assert scorer.score_universe({"event": [old, sample()]}, {"event": 1}, REGIME) == []


def test_exact_horizon_snapshot_no_legacy_leak():
    run = SimpleNamespace(id="abc", score_snapshot=json.loads(json.dumps(packet())))
    assert read_run_scores(run) == ([], "saved")
    archived = read_run_horizons(run)
    assert archived["score_status"] == "saved"
    assert archived["rejected"] == {"out_of_scope": 1}
    assert [g["unit"] for g in archived["groups"]] == ["minute", "session"]
    assert all(g["rows"][0]["eligible"] is False for g in archived["groups"])
    archived["groups"].clear()
    assert len(read_run_horizons(run)["groups"]) == 2
    run.score_snapshot["horizons"]["groups"][0]["signals"][0]["expires_at"] = DECISION.isoformat()
    assert read_run_horizons(run)["score_status"] == "invalid_snapshot"
    run.score_snapshot = build_score_snapshot("abc", [], {}, DECISION.isoformat())
    assert "horizons" not in run.score_snapshot
    assert read_run_horizons(run)["score_status"] == "unscoped"
    assert read_run_horizons(None)["score_status"] == "no_run"


def test_horizon_reader_is_get_only_and_uses_run_id():
    from sqlalchemy import event
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from api.db.models import PipelineRun
    from api.routes.research import router, saved_horizons

    assert any(r.path == "/api/research/horizons" and r.methods == {"GET"} for r in router.routes)

    async def run():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(PipelineRun.__table__.create)
        async with async_sessionmaker(engine)() as db:
            for key, state, data in [
                ("abc", "completed", packet()), ("later", "completed", None),
                ("running", "running", packet()),
            ]:
                db.add(PipelineRun(id=key, started_at=DECISION.replace(tzinfo=None),
                                   score_snapshot=data, status=state))
            await db.commit()
            sql = []
            event.listen(engine.sync_engine, "before_cursor_execute",
                         lambda _, __, statement, *args: sql.append(statement))
            assert (await saved_horizons(db))["score_status"] == "legacy_unavailable"
            assert len((await saved_horizons(db, run_id="abc"))["groups"]) == 2
            assert (await saved_horizons(db, run_id="running"))["score_status"] == "no_run"
            assert len(sql) == 3 and all(s.lstrip().upper().startswith("SELECT") for s in sql)
        await engine.dispose()

    asyncio.run(run())
