"""Synthetic, isolated checks for the saved-rankings read route."""

import asyncio
from datetime import datetime

from sqlalchemy import event
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.db.models import PipelineRun
from api.routes.research import router, saved_rankings


def _snapshot(run_id):
    return {
        "schema_version": 1,
        "scoring_method": "confidence_weighted_regime_v1",
        "run_id": run_id,
        "decision_at": "2026-01-06T15:45:00+00:00",
        "rows": [{
            "rank": i + 1, "ticker": f"T{i}", "final_score": (20 - i) / 100,
            "confidence": .71, "signal_scores": {"example": 0.0},
            "eligible": bool(i % 2), "gate_flags": {"confidence": True},
            "sector": "Example", "market_cap": None,
        } for i in range(43)],
    }


def test_saved_rankings_are_read_only_paginated_and_bound_to_run():
    assert any(route.path == "/api/research/rankings" and route.methods == {"GET"}
               for route in router.routes)

    async def exercise():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(PipelineRun.__table__.create)
        async with async_sessionmaker(engine)() as db:
            for key, status, snapshot in [
                ("a", "completed", None), ("b", "completed", _snapshot("wrong")),
                ("c", "completed", _snapshot("c")), ("d", "running", _snapshot("d")),
            ]:
                db.add(PipelineRun(id=key, started_at=datetime(2026, 1, 6, 15),
                                  status=status, score_snapshot=snapshot, universe_size=52))
            await db.commit()
            # Even when start times tie, the page boundary is unambiguous.
            sql = []
            event.listen(engine.sync_engine, "before_cursor_execute",
                         lambda c, cur, statement, *args: sql.append(statement))
            page = await saved_rankings(db, limit=2)
            good, invalid = page["runs"]
            assert page["next_offset"] == 2
            assert good["run_id"] == "c" and good["row_count"] == 43
            assert good["universe_size"] == 52 and good["score_status"] == "saved"
            assert good["rows"] == _snapshot("c")["rows"]
            assert good["decision_at"] == _snapshot("c")["decision_at"]
            assert invalid["score_status"] == "invalid_snapshot"
            assert invalid["rows"] == [] and invalid["decision_at"] is None
            last = await saved_rankings(db, limit=2, offset=2)
            assert last["next_offset"] is None
            assert last["runs"][0]["score_status"] == "legacy_unavailable"
            assert last["runs"][0]["decision_at"] is None
            assert (await saved_rankings(db, run_id="c"))["runs"] == [good]
            assert (await saved_rankings(db, run_id="d"))["runs"] == []
            assert len(sql) == 4 and all(q.lstrip().upper().startswith("SELECT") for q in sql)
        await engine.dispose()

    asyncio.run(exercise())
