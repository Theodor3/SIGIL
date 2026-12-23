"""Isolated ASGI and temporary SQLite only. No Sigil lifespan, settings or credentials."""
import asyncio
import sys
from types import SimpleNamespace

from fastapi import FastAPI
import httpx
import pytest

from api.routes import dev_board as board


@pytest.fixture
def ledger(tmp_path, monkeypatch):
    monkeypatch.setattr(board.store, "ROOT", tmp_path)
    monkeypatch.setenv("SIGIL_BOARD_DIR", str(tmp_path / "private"))
    monkeypatch.setitem(sys.modules, "api.config.settings",
                        SimpleNamespace(settings=SimpleNamespace(auth_password="fixture")))
    monkeypatch.setitem(sys.modules, "api.auth",
                        SimpleNamespace(verify_session=lambda cookie: cookie == "fixture-session"))
    return tmp_path / "private" / "board.sqlite"


def client(origin="https://sigil.test", signed_in=True):
    app = FastAPI()
    app.include_router(board.router)
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url=origin,
        headers={"X-Sigil-Board": "1"},
        cookies={"sigil_session": "fixture-session"} if signed_in else {},
    )


URL = "/api/dev-board"
ORIGIN = {"Origin": "https://sigil.test"}
CARD = dict(cmd="claim", owner="UI-1", title="Chart work", scope=["web/src/charts"])


def test_board_gate_and_read_without_initialization(ledger):
    async def exercise():
        async with client(signed_in=False) as c:
            assert (await c.get(URL, headers={"Authorization": "Bearer ignored"})).status_code == 401
            assert (await c.post(URL, json=CARD, headers=ORIGIN)).status_code == 401
        async with client() as c:
            for h in ({"Origin": "https://other.test"}, {"Sec-Fetch-Site": "same-site"},
                      {"X-Sigil-Board": ""}):
                assert (await c.get(URL, headers=h)).status_code == 403
                assert (await c.post(URL, headers={**ORIGIN, **h}, json=CARD)).status_code == 403
            assert (await c.post(URL, json=CARD)).status_code == 403
            result = await c.get(URL)
            assert result.status_code == 200 and result.json()["tasks"] == []
            assert result.headers["cache-control"] == "no-store"
            assert not ledger.parent.exists()
    asyncio.run(exercise())


def test_unconfigured_dashboard_requires_direct_loopback(ledger):
    sys.modules["api.config.settings"].settings.auth_password = ""
    async def exercise():
        async with client(signed_in=False) as c:
            assert (await c.get(URL)).status_code == 401
        async with client("http://127.0.0.1:3000", signed_in=False) as c:
            assert (await c.get(URL)).status_code == 200
            assert (await c.get(URL, headers={"X-Forwarded-For": "192.0.2.2"})).status_code == 401
    asyncio.run(exercise())


def test_claim_overlap_stale_writes_and_cli_handoff(ledger):
    async def exercise():
        async with client() as c:
            async def post(**kwargs):
                return await c.post(URL, headers=ORIGIN, json=kwargs)

            for invalid in (dict(CARD, cmd="run"), dict(CARD, file="x"), dict(CARD, cmd="export")):
                assert (await post(**invalid)).status_code == 422
            assert not ledger.exists()
            card = (await post(**CARD)).json()
            assert card["revision"] == 1 and card["status"] == "claimed"
            assert (await post(**dict(CARD, title="Other", scope=["Web/src/Charts/A.tsx"]))).status_code == 409
            assert (await post(**dict(CARD, title="Bad", scope=["../bad"]))).status_code == 409
            action = dict(id=card["id"], owner="UI-1", note="Chart units", cmd="update")
            assert (await post(**action)).status_code == 422
            assert (await post(**action, revision=1)).status_code == 200
            assert (await post(**action, revision=1)).status_code == 409
            with board.store.session(write=True) as db:
                board.store.change(db, **dict(action, cmd="handoff"))
            latest = (await c.get(URL)).json()["tasks"][0]
            assert latest["status"] == "queued" and latest["revision"] == 3
            assert latest["history"][-1]["action"] == "handoff"
            acquired = (await post(cmd="take", id=card["id"], owner="UI-2", revision=3)).json()
            assert acquired["owner"] == "UI-2"
            assert (await post(**action, revision=4)).status_code == 409
    asyncio.run(exercise())


def test_blocked_after_two_failures_and_released_on_done(ledger):
    with board.store.session(write=True) as db:
        card = board.store.change(db, **CARD)
        def record(command):
            return board.store.change(db, command, id=card["id"], owner="UI-1", note="Fixture")
        record("fail")
        assert record("fail")["status"] == "blocked"
        with pytest.raises(ValueError):
            record("update")
        with pytest.raises(ValueError):
            board.store.change(db, **dict(CARD, title="Other"))
        assert not record("resolve")["stuck"]
        record("done")
        assert board.store.change(db, **dict(CARD, title="Other"))["status"] == "claimed"
