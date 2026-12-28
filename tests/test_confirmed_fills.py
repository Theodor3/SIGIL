"""Run the production fill paths against synthetic brokers and an in-memory ledger.

No API settings, database engine, FastAPI server, credentials, Alpaca SDK or
network are loaded. Mock modules are scoped to each test, including the dynamic
imports performed inside the actual route and broker methods.
"""
import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
from types import SimpleNamespace as Row
import unittest
from unittest.mock import ANY, AsyncMock, MagicMock, patch

from api.execution.confirmed_fills import arrival_limit, is_intent, new_intent, Unconfirmed


ROOT = Path(__file__).resolve().parents[1]
SELL = "12345678-0000-4000-9000-000000000001"
BUY = "12345678-0000-4000-9000-000000000002"


def load_module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT.joinpath(*name.split(".")).with_suffix(".py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class Trade(Row):
    status = ticker = opened_at = id = MagicMock()


class Record(Row):
    status = measurement_version = id = filled_price = submitted_at = MagicMock()
    submitted_at.__ge__.return_value = True


class Query:
    def __init__(self, model):
        self.model = model

    def __getattr__(self, _):
        return lambda *args, **kwargs: self


class Session:
    def __init__(self):
        self.records = []
        self.trades = []
        self.commit = AsyncMock()
        self.rollback = AsyncMock()
        self.flush = AsyncMock()

    def add(self, obj):
        (self.records if isinstance(obj, Record) else self.trades).append(obj)

    async def execute(self, query):
        rows = ([r for r in self.trades if r.status == "open"] if query.model == Trade
                else [r for r in self.records if r.status not in {"filled","expired","rejected","canceled"}])
        return Row(scalars=lambda: Row(all=lambda: rows),
                   scalar_one_or_none=lambda: rows[0] if rows else None)


def response(status="filled", qty=6, price=20, side="sell", key=SELL, ticker="ABC"):
    return Row(order_id=key, ticker=ticker, side=side, status=status,
               qty=6 if side=="sell" else 5,
               filled_qty=qty, filled_price=price)


class EchoClientID(AsyncMock):
    async def __call__(self, *args, **kwargs):
        result = await super().__call__(*args, **kwargs)
        return Row(**vars(result), client_order_id=kwargs["client_order_id"])


class ConfirmedFillTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        settings = Row(require_market_hours=False, order_limit_collar_pct=.01,
                       rebalance_keep_rank=50, rebalance_max_turnover_pct=.25,
                       max_spread_bps=150, implausible_spread_bps=500)
        self.paper = Row(
            is_demo=False, cancel_all_orders=AsyncMock(return_value=0),
            has_open_orders=AsyncMock(return_value=False), get_order_fill=AsyncMock(return_value=None),
            get_positions=AsyncMock(return_value=[Row(ticker="ABC", qty=6, side="long", qty_available=6)]),
            get_account=AsyncMock(return_value=Row(cash=120)),
            submit_order=EchoClientID(return_value=response()),
        )
        modules = {
            "api.config.settings": Row(settings=settings),
            "api.db": Row(get_db=None),
            "api.db.state": Row(set_state=AsyncMock()),
            "api.db.models": Row(Trade=Trade, OrderExecution=Record),
            "api.model.portfolio_inputs": Row(UnsafePortfolioRun=ValueError, latest_inputs=None,
                                              still_current=AsyncMock(return_value=True)),
            "api.execution.rebalancer": Row(compute_rebalance=None),
            "fastapi": Row(APIRouter=lambda **_: Row(post=lambda _: lambda f:f, get=lambda _: lambda f:f),
                           Depends=lambda x: x),
            "sqlalchemy": Row(case=None, func=None, select=Query, and_=MagicMock(), or_=MagicMock()),
            "sqlalchemy.ext.asyncio": Row(AsyncSession=Session),
            "alpaca.trading.requests": Row(LimitOrderRequest=Row, MarketOrderRequest=Row),
            "alpaca.trading.enums": Row(OrderSide=Row(BUY="buy", SELL="sell"), TimeInForce=Row(DAY="day")),
        }
        scope = patch.dict(sys.modules, modules)
        scope.start()
        self.addCleanup(scope.stop)
        self.sdk = load_module("api.execution.alpaca_broker")
        self.broker_type = self.sdk.AlpacaBroker
        self.sdk.AlpacaBroker = lambda: self.paper
        self.tracker = load_module("api.tracker.execution")
        self.route = load_module("api.routes.portfolio")
        self.db = Session()
        for q, p in [(4, 10), (2, 15)]:
            self.db.add(Trade(status="open", ticker="ABC", shares=q, side="long", entry_price=p,
                              opened_at=datetime(2026,1,1), signal_drivers={}, regime_at_entry="test"))
        self.plan = Row(sells=[Row(ticker="ABC", shares=6, reason="exit")],
                        buys=[Row(ticker="XYZ", shares=5, reason="new")], skipped=[])
        self.quotes = {n:self.sdk.Quote(n,20,20,datetime.now(timezone.utc),"sip") for n in ["ABC","XYZ"]}
        self.paper.get_quotes = AsyncMock(return_value=self.quotes)
        self.payload = dict(inputs=object(), current_positions={"ABC":{"shares":6}}, target_weights={},
                            prices={"ABC":900, "XYZ":9}, account=Row(cash=0, portfolio_value=120),
                            exposure=1, ranks={}, regime_id="test", targets=[], quotes={})
        self.route.compute_rebalance = lambda **_: self.plan
        self.route.latest_inputs = AsyncMock(return_value=self.payload["inputs"])
        self.route._price_rebalance = AsyncMock(return_value=(self.payload,None))

    def totals(self):
        return (sum(t.shares for t in self.db.trades if t.status=="open"),
                sum(t.realized_pnl for t in self.db.trades if t.status=="closed"))

    async def run_plan(self):
        return await self.route.rebalance_execute(self.db)

    async def test_partial_then_completed_with_different_average_is_fifo_once(self):
        self.paper.submit_order.return_value = response("partially_filled",2,20)
        result = await self.run_plan()
        self.assertEqual(result["orders"][0]["shares"],2)
        self.assertEqual(result["pending"][0]["status"],"partially_filled")
        self.assertEqual(self.totals(), (4,20))
        self.paper.submit_order.assert_awaited_once_with("ABC",6,"sell",limit_price=19.80,client_order_id=ANY)
        self.route.set_state.assert_not_awaited()
        rec, = self.db.records
        self.assertEqual(rec.filled_qty,2)
        # Same cumulative quantity appears again, followed by $132 cumulative.
        self.paper.get_order_fill.side_effect = [
            vars(response("partially_filled",2,20)), vars(response("filled",6,22))]
        for expected in [(4,20),(0,62),(0,62)]:
            await self.tracker.reconcile_executions(self.db,self.paper)
            self.assertEqual(self.totals(),expected)
        self.assertEqual(rec.filled_qty,6)
        self.assertEqual(sorted(t.exit_price for t in self.db.trades),[20,23,23])

    async def test_pending_sale_expiring_after_one_partial(self):
        self.paper.submit_order.return_value = response("OrderStatus.NEW","0",None)
        result = await self.run_plan()
        self.assertFalse(result["orders"])
        self.assertEqual(self.totals(),(6,0))
        self.paper.get_order_fill.return_value = vars(response("expired",1,22))
        await self.tracker.reconcile_executions(self.db,self.paper)
        self.assertEqual(self.totals(),(5,12))
        self.assertEqual(self.db.records[0].status,"expired")

    async def test_late_buy_does_not_add_requested_shares_to_old_basis(self):
        self.plan.sells = []
        self.payload["account"].cash=120
        self.paper.submit_order.return_value = response("new",0,None,"buy",BUY,"XYZ")
        self.assertFalse((await self.run_plan())["orders"])
        self.assertEqual(self.totals(),(6,0))
        self.paper.get_order_fill.return_value = vars(response("filled",5,18,"buy",BUY,"XYZ"))
        await self.tracker.reconcile_executions(self.db,self.paper)
        self.assertEqual(self.totals(),(11,0))
        self.assertEqual(self.db.trades[-1].entry_price,18)
        self.assertEqual(self.db.trades[-1].ticker,"XYZ")

    async def test_missing_price_or_qty_wrong_id_unknown_status_do_not_move_lots(self):
        for values in [dict(filled_price=None),dict(filled_qty=None),dict(filled_qty=7),
                       dict(filled_qty=1.5),dict(filled_price=float("nan")),dict(order_id="other"),
                       dict(status="demo_filled"),dict(ticker="XYZ"),dict(side="buy")]:
            with self.subTest(values=values):
                rec = Record(order_id=SELL,ticker="ABC",side="sell",shares=6,
                             status="submitted",filled_qty=0,filled_price=None,measurement_version=3)
                info = {**vars(response()), **values}
                self.assertEqual(await self.tracker.confirm_execution(self.db,rec,info),0)
                self.assertEqual(rec.status,"needs_review")
                self.assertEqual(self.totals(),(6,0))

    async def test_terminal_without_quantity_traded_cannot_fund_buy(self):
        for status in ["canceled","rejected","expired"]:
            with self.subTest(status=status):
                self.paper.submit_order.reset_mock()
                self.paper.submit_order.return_value = response(status,0,None)
                result = await self.run_plan()
                self.assertEqual(result["orders"],[])
                self.assertEqual(result["errors"][0]["status"],status)
                self.assertEqual(self.totals(),(6,0))
                self.paper.submit_order.assert_awaited_once()
                self.route.set_state.assert_not_awaited()

    async def test_unresolved_id_is_not_replaced_with_fallback(self):
        for key in (None,"","None","unknown"):
            self.db.records.clear()
            self.paper.submit_order.return_value = response(key=key)
            self.assertIn("error",await self.run_plan())
            self.assertTrue(is_intent(self.db.records[0].order_id))
            self.assertEqual(self.db.records[0].status,"needs_review")
        self.assertEqual(self.totals(),(6,0))

    async def test_inadequate_confirmed_cash_or_broker_cash_stops_buy(self):
        self.paper.get_account.return_value = Row(cash=99)
        result = await self.run_plan()
        self.assertEqual(len(result["orders"]),1)
        self.assertIn("cash",result["errors"][0]["error"])
        self.paper.submit_order.assert_awaited_once()
        self.assertEqual(self.totals(),(0,50))

    async def test_successful_filled_pair_uses_confirmed_price(self):
        self.paper.submit_order.side_effect=[response(),response("filled",5,19,"buy",BUY,"XYZ")]
        result = await self.run_plan()
        self.assertNotIn("error",result)
        self.assertEqual(len(result["orders"]),2)
        self.assertEqual(self.totals(),(5,50))
        self.assertEqual(self.db.trades[-1].entry_price,19)
        self.route.set_state.assert_awaited_once()

    async def test_post_cancel_fill_invalidates_plan_even_after_ledger_matches(self):
        self.db.trades.pop()
        self.paper.get_positions.return_value = [Row(ticker="ABC", qty=4, side="long", qty_available=4)]
        result = await self.run_plan()
        self.assertIn("changed during reconciliation",result["error"])
        self.paper.submit_order.assert_not_awaited()

    async def test_sale_needs_fresh_available_long_inventory(self):
        for qty, available in [(4,4),(6,4),(6,None)]:
            with self.subTest(qty=qty, available=available):
                self.paper.get_positions.side_effect = [
                    [Row(ticker="ABC",qty=6)],
                    [Row(ticker="ABC",qty=qty,side="long",qty_available=available)],
                ]
                result = await self.run_plan()
                self.assertIn("error",result)
                self.paper.submit_order.assert_not_awaited()

    async def test_expired_v3_has_no_dollar_costs_legacy_is_preserved(self):
        expired=Row(measurement_version=3,filled_qty=0,shares=500,delay_bps=10,decision_mid=100)
        partial=Row(measurement_version=3,filled_qty=3,shares=500,delay_bps=20,decision_mid=100)
        old=Row(measurement_version=2,filled_qty=None,shares=5,delay_bps=10,decision_mid=100)
        cost=self.tracker._dollar_weighted([expired, partial, old],"delay_bps","decision_mid")
        self.assertEqual(cost,{"orders":2,"bps":13.75,"dollars":1.1})

    async def test_provider_errors_are_not_exposed(self):
        self.paper.submit_order.side_effect=RuntimeError("raw broker detail")
        result=await self.run_plan()
        self.assertNotIn("raw broker detail",str(result))
        self.assertIn("error",result)
        self.assertTrue(is_intent(self.db.records[0].order_id))
        self.assertEqual(self.db.records[0].status,"awaiting_ack")
        self.assertEqual(self.totals(),(6,0))

    async def test_crash_after_submit_only_looks_up_committed_intent(self):
        def interruption(*args, **kwargs):
            self.db.commit.assert_awaited_once()
            self.assertEqual(self.db.records[0].order_id,kwargs["client_order_id"])
            raise TimeoutError("acknowledgment lost")
        self.paper.submit_order.side_effect = interruption
        self.assertIn("error",await self.run_plan())
        rec, = self.db.records
        intent=rec.order_id
        self.assertTrue(is_intent(intent))
        self.assertLessEqual(len(intent),48)
        self.assertIn("pending",(await self.run_plan())["error"])
        self.paper.cancel_all_orders.assert_awaited_once()
        self.paper.submit_order.assert_awaited_once()
        self.assertEqual(self.totals(),(6,0))
        self.paper.get_order_fill.return_value = dict(vars(response()), client_order_id=intent)
        resolved = await self.tracker.reconcile_executions(self.db,self.paper)
        self.paper.get_order_fill.assert_awaited_once_with(intent)
        self.assertEqual(resolved,{"reconciled":1, "still_open":0})
        self.assertEqual(rec.order_id,SELL)
        await self.tracker.reconcile_executions(self.db,self.paper)
        self.assertEqual(self.totals(),(0,50))
        self.paper.submit_order.assert_awaited_once()

    async def test_intent_recovery_checks_identity_and_requested_size(self):
        self.paper.submit_order.side_effect = TimeoutError()
        await self.run_plan()
        rec, = self.db.records
        intent=rec.order_id
        for bad in [dict(client_order_id=new_intent()),dict(ticker="XYZ"),
                    dict(side="buy"),dict(qty=7),dict(order_id=None)]:
            with self.subTest(bad=bad):
                self.paper.get_order_fill.return_value = {**vars(response()),"client_order_id":intent,**bad}
                result = await self.tracker.reconcile_executions(self.db,self.paper)
                self.assertEqual(result["still_open"],1)
                self.assertEqual(rec.order_id,intent)
                self.assertEqual(self.totals(),(6,0))
        self.paper.submit_order.assert_awaited_once()

    async def test_uncommitted_intent_never_reaches_broker(self):
        self.db.commit.side_effect=RuntimeError("storage unavailable")
        self.assertIn("error",await self.run_plan())
        self.paper.submit_order.assert_not_awaited()
        self.assertEqual(self.totals(),(6,0))

    async def test_market_rechecked_before_sale(self):
        self.route.settings.require_market_hours = True
        self.paper.seconds_until_market_open = AsyncMock(return_value=0)
        self.paper.is_market_open = AsyncMock(return_value=False)
        self.assertIn("error",await self.run_plan())
        self.paper.submit_order.assert_not_awaited()

    async def test_legacy_rebuild_refuses_any_confirmed_fill_record(self):
        self.db.execute = AsyncMock(return_value=Row(scalar_one_or_none=lambda:
            Record(status="expired",filled_qty=2,measurement_version=3)))
        self.paper.get_fills = AsyncMock()
        result=await self.route.rebuild_closed_trades(self.db)
        self.assertIn("error",result)
        self.assertEqual(result["rebuilt"],0)
        self.paper.get_fills.assert_not_awaited()
        self.db.commit.assert_not_awaited()

    async def test_legacy_execute_uses_same_pending_gate(self):
        self.paper.submit_order.return_value=response("new",0,None)
        outcome=await self.route.execute_targets(self.db)
        self.assertTrue(outcome["pending"])
        self.assertFalse(outcome["orders"])
        self.assertEqual(self.totals(),(6,0))
        self.paper.submit_order.assert_awaited_once()

    async def test_stale_quotes_or_open_orders_stop_before_submission(self):
        self.paper.has_open_orders.return_value=True
        self.assertIn("error",await self.run_plan())
        self.paper.has_open_orders.return_value=False
        self.quotes["ABC"].ts -= timedelta(minutes=2)
        self.assertIn("error",await self.run_plan())
        self.paper.submit_order.assert_not_awaited()
        self.assertEqual(self.totals(),(6,0))
        with self.assertRaises(Unconfirmed):
            arrival_limit(None,"ABC","buy",.01)

    async def test_legacy_reconcile_does_not_replay_and_no_manually_invented_sale(self):
        rec=Record(order_id=SELL,ticker="ABC",side="sell",shares=6,measurement_version=2,
                   status="submitted",filled_qty=None,filled_price=None,planning_price=18,
                   quote_unreliable=False,arrival_mid=19)
        await self.tracker.confirm_execution(self.db,rec,vars(response()))
        self.assertEqual(rec.filled_qty,6)
        self.paper.get_positions.return_value=[]
        self.assertTrue((await self.route.reconcile_trades(self.db))["mismatches"])
        self.assertIn("error",await self.route.close_trade(1,self.db))
        self.assertIn("error",await self.route.close_all_trades(self.db))
        self.assertEqual(self.totals(),(6,0))

    async def test_sdk_poll_waits_for_terminal_status_after_partial_average(self):
        broker = self.broker_type.__new__(self.broker_type)
        broker._demo=False
        client_id=new_intent()
        first = Row(id=SELL,client_order_id=client_id,qty="6",symbol="ABC",status="OrderStatus.PARTIALLY_FILLED",
                    side="OrderSide.SELL",filled_qty="1",filled_avg_price="19")
        last = Row(**{**vars(first),"status":"OrderStatus.FILLED","filled_qty":"6","filled_avg_price":"20"})
        broker._get_client = lambda: Row(submit_order=lambda request:first,get_order_by_id=lambda key:last)
        with patch.object(self.sdk.asyncio,"sleep",AsyncMock()):
            reply = await broker.submit_order("ABC",6,"sell",limit_price=19,client_order_id=client_id)
        self.assertEqual(reply.status,"filled")
        self.assertEqual(int(reply.filled_qty),6)
        self.assertEqual(float(reply.filled_price),20)
        lookup=MagicMock(return_value=last)
        broker._get_client = lambda: Row(get_order_by_client_id=lookup)
        self.assertEqual((await broker.get_order_fill(client_id))["order_id"],SELL)
        lookup.assert_called_once_with(client_id)

    async def test_no_market_fallback_or_demo_fills(self):
        broker = self.broker_type.__new__(self.broker_type)
        broker._get_client = MagicMock()
        for demo,price in [(True,20),(False,None),(False,0),(False,float("nan"))]:
            broker._demo=demo
            with self.assertRaises(Unconfirmed):
                await broker.submit_order("ABC",6,"sell",limit_price=price,client_order_id=new_intent())
        broker._get_client.assert_not_called()


if __name__=="__main__":
    unittest.main()
