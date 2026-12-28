"""Real SQLAlchemy mappings and transaction boundaries, SQLite memory only.

Do not import api.db (it builds the configured engine) or application settings.
The isolated module loaders below bind only the model and tracker source files.
"""
import importlib.util
from datetime import datetime, timedelta
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


ROOT = Path(__file__).resolve().parents[1]


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


with patch.dict(sys.modules, {
    "api.config.settings": SimpleNamespace(settings=SimpleNamespace(implausible_spread_bps=500)),
    "api.db": SimpleNamespace(),
}):
    models = _load("api.db.models", "api/db/models.py")
    tracker = _load("_paper_sql_tracker", "api/tracker/execution.py")

Execution = models.OrderExecution
Trade = models.Trade
OID = "1d2fa134-5c87-481d-bab0-83136487332f"
INTENT = "sigil-v3-00000000000000000000000000000001"


def lot(shares, cost, symbol="AAA"):
    return Trade(ticker=symbol, shares=shares, side="long", entry_price=cost,
                 opened_at=datetime(2026, 7, 1), status="open",
                 signal_drivers={"test": 0.4}, regime_at_entry="fixture")


def reply(status, qty, price, side="sell"):
    return dict(order_id=OID, client_order_id=INTENT, qty="6", ticker="AAA", side=side, status=status,
                filled_qty=str(qty), filled_price=None if price is None else str(price))


class PaperLotsSQL(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        self.addAsyncCleanup(self.engine.dispose)
        async with self.engine.begin() as conn:
            await conn.run_sync(models.Base.metadata.create_all,
                                tables=[Execution.__table__, Trade.__table__])
        self.session = async_sessionmaker(self.engine, expire_on_commit=False)

    def stage(self, db, side="sell", oid=OID):
        return tracker.record_order(
            db, order_id=oid, ticker="AAA", side=side, shares=6,
            reason="entry" if side == "buy" else "exit", planning_price=20, limit_price=20,
        )

    async def seed(self, *lots, side="sell"):
        async with self.session() as db:
            db.add_all(list(lots))
            order = self.stage(db, side)
            # Pending v3 confirmations must outlive the old seven-day cutoff.
            order.submitted_at = datetime.utcnow() - timedelta(days=30)
            await db.commit()

    async def reconcile(self, result, lookup=OID):
        broker = SimpleNamespace(get_order_fill=AsyncMock(return_value=result))
        async with self.session() as db:
            status = await tracker.reconcile_executions(db, broker)
        broker.get_order_fill.assert_awaited_once_with(lookup)
        return status

    async def persisted(self):
        # Force a second transaction and identity map after each change.
        async with self.session() as db:
            order = (await db.scalars(select(Execution))).one()
            rows = (await db.scalars(select(Trade).order_by(Trade.id))).all()
        return order, rows

    async def test_recover_unacknowledged_intent_then_follow_broker_id(self):
        async with self.session() as db:
            self.stage(db, "buy", INTENT)
            await db.commit()
        await self.reconcile(None, INTENT)
        order, rows = await self.persisted()
        self.assertEqual((order.status, order.order_id, rows), ("awaiting_ack", INTENT, []))
        await self.reconcile(reply("partially_filled", 4, 10, "buy"), INTENT)
        order, rows = await self.persisted()
        self.assertEqual((order.status, order.order_id, order.filled_qty), ("partially_filled", OID, 4))
        await self.reconcile(reply("filled", 6, 12, "buy"), OID)
        order, rows = await self.persisted()
        self.assertEqual(order.filled_qty, 6)
        self.assertEqual([(r.shares, r.entry_price) for r in rows], [(4, 10), (2, 16)])

    async def test_partial_sell_then_cancel_with_more_fills_across_fifo_lots(self):
        await self.seed(lot(3, 10), lot(3, 15))
        partial = reply("partially_filled", 2, 20)
        self.assertEqual((await self.reconcile(partial))["reconciled"], 1)
        self.assertEqual((await self.reconcile(partial))["reconciled"], 0)
        order, rows = await self.persisted()
        self.assertEqual((order.measurement_version, order.filled_qty), (3, 2))
        self.assertEqual([(r.status, r.shares) for r in rows],
                         [("open", 1), ("open", 3), ("closed", 2)])
        self.assertEqual(rows[-1].realized_pnl, 20)
        canceled = reply("canceled", 4, 21)
        self.assertEqual((await self.reconcile(canceled))["still_open"], 0)
        order, rows = await self.persisted()
        self.assertEqual((order.status, order.filled_qty, order.filled_price), ("canceled", 4, 21))
        closed = [r for r in rows if r.status == "closed"]
        self.assertEqual([(r.entry_price, r.shares) for r in rows if r.status == "open"], [(15, 2)])
        self.assertEqual(sorted(r.exit_price for r in closed), [20, 22, 22])
        self.assertEqual(sum(r.realized_pnl for r in closed), 39)
        self.assertTrue(all(r.regime_at_entry == "fixture" and r.closed_at for r in closed))
        broker = SimpleNamespace(get_order_fill=AsyncMock(return_value=canceled))
        async with self.session() as db:
            await tracker.reconcile_executions(db, broker)
        broker.get_order_fill.assert_not_awaited()

    async def test_partial_buy_then_full_and_stale_order_identity_map(self):
        await self.seed(side="buy")
        async with self.session() as stale:
            cached = (await stale.scalars(select(Execution))).one()
            await stale.commit()
            await self.reconcile(reply("partially_filled", 3, 18, "buy"))
            self.assertEqual(cached.filled_qty, 0)
            full = reply("filled", 6, 19, "buy")
            broker = SimpleNamespace(get_order_fill=AsyncMock(return_value=full))
            await tracker.reconcile_executions(stale, broker)
            self.assertEqual(cached.filled_qty, 6)
            self.assertEqual(await tracker.confirm_execution(stale, cached, full), 0)
            await stale.commit()
        order, rows = await self.persisted()
        self.assertEqual(order.filled_price, 19)
        self.assertEqual([(r.shares, r.entry_price) for r in rows], [(3, 18), (3, 20)])
        self.assertEqual(sum(r.shares * r.entry_price for r in rows), 114)

    async def test_stale_trade_identity_does_not_resurrect_sold_shares(self):
        await self.seed(lot(6, 10))
        async with self.session() as stale:
            cached = (await stale.scalars(select(Trade))).one()
            await stale.commit()
            await self.reconcile(reply("partially_filled", 2, 20))
            self.assertEqual(cached.shares, 6)
            broker = SimpleNamespace(get_order_fill=AsyncMock(return_value=reply("filled", 6, 22)))
            await tracker.reconcile_executions(stale, broker)
        order, rows = await self.persisted()
        self.assertEqual(order.filled_qty, 6)
        self.assertEqual(sum(r.shares for r in rows), 6)
        self.assertTrue(all(r.status == "closed" for r in rows))
        self.assertEqual(sum(r.realized_pnl for r in rows), 72)

    async def test_expired_without_quantity_leaves_inventory_unchanged(self):
        await self.seed(lot(6, 10))
        await self.reconcile(reply("new", 0, None))
        await self.reconcile(reply("expired", 0, None))
        order, rows = await self.persisted()
        self.assertEqual((order.status, order.filled_qty, order.filled_price), ("expired", 0, None))
        self.assertEqual([(r.status, r.shares, r.realized_pnl) for r in rows], [("open", 6, None)])

    async def test_duplicate_order_id_rolls_back_lots_and_watermark_together(self):
        await self.seed(lot(6, 10))
        fill = reply("filled", 6, 20)
        async with self.session() as db:
            order = (await db.scalars(select(Execution))).one()
            self.assertEqual(await tracker.confirm_execution(db, order, fill), 6)
            await db.flush()
            self.stage(db)
            with self.assertRaises(IntegrityError):
                await db.commit()
            await db.rollback()
        order, rows = await self.persisted()
        self.assertEqual((order.status, order.filled_qty), ("submitted", 0))
        self.assertEqual([(r.status, r.shares) for r in rows], [("open", 6)])
        await self.reconcile(fill)
        order, rows = await self.persisted()
        self.assertEqual(order.filled_qty, 6)
        self.assertEqual([(r.status, r.realized_pnl) for r in rows], [("closed", 60)])

    async def test_other_symbols_cannot_cover_extra_sale(self):
        await self.seed(lot(2, 10), lot(30, 12, "BBB"))
        status = await self.reconcile(reply("filled", 6, 20))
        self.assertEqual(status["still_open"], 1)
        order, rows = await self.persisted()
        self.assertEqual((order.status, order.filled_qty), ("needs_review", 0))
        self.assertEqual([(r.ticker, r.shares, r.status) for r in rows],
                         [("AAA", 2, "open"), ("BBB", 30, "open")])
