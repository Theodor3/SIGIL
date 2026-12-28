"""Alpaca paper-only bridge via alpaca-py SDK."""
from __future__ import annotations

import asyncio
import hashlib
from dataclasses import dataclass
from datetime import datetime

from api.config.settings import settings
from api.execution.confirmed_fills import TERMINAL, Unconfirmed, amount, is_intent, order_id, status_of


@dataclass
class AccountInfo:
    equity: float
    cash: float
    buying_power: float
    portfolio_value: float
    currency: str = "USD"


@dataclass
class Position:
    ticker: str
    qty: int
    side: str
    avg_entry: float
    current_price: float
    market_value: float
    unrealized_pnl: float
    unrealized_pnl_pct: float
    qty_available: float | None = None


@dataclass
class OrderResult:
    order_id: str
    ticker: str
    side: str
    qty: int
    status: str
    # The SDK may return numeric strings. Validate them before any ledger update.
    filled_price: float | str | None = None
    filled_qty: float | str | None = None
    client_order_id: str | None = None


def _snapshot(order):
    """Use the ID, side, ticker, price and quantity from one broker response."""
    return {
        "order_id": order_id(order.id),
        "client_order_id": order.client_order_id,
        "qty": order.qty,
        "ticker": order.symbol,
        "side": status_of(order.side),
        "status": status_of(order.status),
        "filled_qty": order.filled_qty,
        "filled_price": order.filled_avg_price,
    }


@dataclass
class Quote:
    """A two-sided quote. Cost measurement needs both sides: a buy lifts the ask and
    a sell hits the bid, so benchmarking both against one side makes a clean fill
    look free on one and a full spread's loss on the other.

    `feed` records which tape answered, because it decides whether spread_bps means
    anything. On the free Alpaca plan quotes come from IEX alone -- roughly 2-3% of US
    volume -- and for anything short of a mega-cap IEX's own book is frequently wide
    or stale while the consolidated NBBO is tight. IMKTA, a $1.74bn grocery chain,
    quoted 2961bps that way. Treating that as a real spread blocked tradeable names
    and poisoned every cost figure benchmarked against the mid.
    """
    ticker: str
    bid: float | None = None
    ask: float | None = None
    ts: datetime | None = None
    # "sip" (consolidated, trustworthy), "iex" (single venue, spread unreliable),
    # "demo", or None when unknown
    feed: str | None = None

    @property
    def mid(self) -> float | None:
        if self.bid and self.ask and self.bid > 0 and self.ask > 0:
            return (self.bid + self.ask) / 2
        # One-sided book: the side we do have is the best reference available
        return self.ask or self.bid or None

    @property
    def spread_bps(self) -> float | None:
        if not (self.bid and self.ask) or self.bid <= 0 or self.ask <= 0:
            return None
        mid = (self.bid + self.ask) / 2
        return (self.ask - self.bid) / mid * 10_000 if mid > 0 else None

    @property
    def is_reliable(self) -> bool:
        """Whether this quote's spread can be believed.

        A consolidated quote is taken at face value. A single-venue quote is only
        believed while it stays inside implausible_spread_bps: past that it is far
        more likely to be an empty IEX book than a real market, and the caller must
        neither act on it nor measure against it.
        """
        if self.feed == "sip":
            return True
        spread = self.spread_bps
        if spread is None:
            # No two-sided quote to judge; the mid is still the best available
            # reference, so don't brand it unreliable on that basis alone
            return True
        return spread <= settings.implausible_spread_bps


def _demo_price(ticker: str) -> float:
    """Deterministic stand-in price, unchanged from the original demo path."""
    seed = int(hashlib.md5(ticker.encode()).hexdigest()[:8], 16)
    return 50 + (seed % 400)


class AlpacaBroker:
    def __init__(self):
        self._client = None
        self._demo = not (settings.alpaca_api_key and settings.alpaca_secret_key)
        # Which data feed this account can actually read. Resolved once on the first
        # quote fetch by asking for SIP and seeing whether the plan allows it, then
        # reused -- retrying SIP on every call would add a failed request per
        # rebalance for an answer that only changes when the subscription does.
        self._data_feed: str | None = None

    @property
    def is_demo(self) -> bool:
        return self._demo

    def _get_client(self):
        if self._demo:
            return None
        if self._client is None:
            from alpaca.trading.client import TradingClient
            self._client = TradingClient(
                settings.alpaca_api_key,
                settings.alpaca_secret_key,
                paper=True,
            )
        return self._client

    async def get_account(self) -> AccountInfo:
        if self._demo:
            return AccountInfo(
                equity=100_000.0,
                cash=100_000.0,
                buying_power=200_000.0,
                portfolio_value=100_000.0,
            )
        client = self._get_client()
        acct = client.get_account()
        return AccountInfo(
            equity=float(acct.equity),
            cash=float(acct.cash),
            buying_power=float(acct.buying_power),
            portfolio_value=float(acct.portfolio_value),
        )

    async def get_positions(self) -> list[Position]:
        if self._demo:
            return []
        client = self._get_client()
        positions = client.get_all_positions()
        return [
            Position(
                ticker=p.symbol,
                qty=int(p.qty),
                side="long" if int(p.qty) > 0 else "short",
                avg_entry=float(p.avg_entry_price),
                current_price=float(p.current_price),
                market_value=float(p.market_value),
                unrealized_pnl=float(p.unrealized_pl),
                unrealized_pnl_pct=float(p.unrealized_plpc) * 100,
                qty_available=float(p.qty_available) if getattr(p, "qty_available", None) is not None else None,
            )
            for p in positions
        ]

    async def submit_order(
        self, ticker: str, qty: int, side: str = "buy",
        limit_price: float | None = None, *, client_order_id: str,
    ) -> OrderResult:
        """Submit only a collared DAY limit with a durably recorded client ID."""
        if (self._demo or not is_intent(client_order_id) or side not in {"buy", "sell"}
                or type(qty) is not int or qty <= 0 or round(amount(limit_price), 2) <= 0):
            raise Unconfirmed("Missing or invalid paper limit order intent")
        from alpaca.trading.requests import LimitOrderRequest
        from alpaca.trading.enums import OrderSide, TimeInForce
        client = self._get_client()
        request = LimitOrderRequest(
            client_order_id=client_order_id,
            symbol=ticker,
            qty=qty,
            side=OrderSide.BUY if side == "buy" else OrderSide.SELL,
            time_in_force=TimeInForce.DAY,
            limit_price=round(limit_price, 2),
        )
        order = client.submit_order(request)
        info = _snapshot(order)
        if (info["ticker"] != ticker or info["side"] != side or amount(info["qty"]) != qty
                or info["client_order_id"] != client_order_id):
            raise Unconfirmed("Submitted order identity mismatch")
        # A partial execution already has an average price. Continue polling
        # until terminal, retaining the latest confirmed snapshot on timeout.
        for _ in range(10):
            if info["status"] in TERMINAL:
                break
            await asyncio.sleep(0.5)
            updated = await self.get_order_fill(info["order_id"])
            if (not updated or amount(updated["qty"]) != qty
                    or any(updated[k] != info[k] for k in ("order_id", "client_order_id", "ticker", "side"))):
                break
            info = updated
        info["qty"] = qty
        return OrderResult(**info)

    async def get_quotes(self, tickers: list[str]) -> dict[str, Quote]:
        """Latest two-sided quotes, keyed by ticker.

        Missing tickers are simply absent — callers treat that as "don't size a
        trade off this one" rather than as a zero price.
        """
        if self._demo:
            now = datetime.utcnow()
            out = {}
            for t in tickers:
                px = _demo_price(t)
                half = px * 0.0005  # 10bps synthetic spread
                out[t] = Quote(ticker=t, bid=px - half, ask=px + half, ts=now,
                               feed="demo")
            return out
        try:
            from alpaca.data.requests import StockLatestQuoteRequest
            from alpaca.data.historical import StockHistoricalDataClient
            data_client = StockHistoricalDataClient(
                settings.alpaca_api_key, settings.alpaca_secret_key
            )

            def _fetch(feed: str | None):
                kwargs = {"symbol_or_symbols": tickers}
                if feed:
                    kwargs["feed"] = feed
                return data_client.get_stock_latest_quote(
                    StockLatestQuoteRequest(**kwargs)
                )

            quotes = None
            # First call only: ask for the consolidated tape and find out whether the
            # plan permits it. Without a subscription this raises, and the answer is
            # cached so it is asked once per process rather than once per rebalance.
            if self._data_feed is None:
                try:
                    quotes = _fetch("sip")
                    self._data_feed = "sip"
                    print("[broker] Quote feed: SIP (consolidated)")
                except Exception as sip_err:
                    self._data_feed = "iex"
                    print(
                        "[broker] SIP quotes unavailable on this plan, using IEX "
                        f"({type(sip_err).__name__}). Single-venue spreads above "
                        f"{settings.implausible_spread_bps:.0f}bps will be treated as "
                        "unreliable rather than as real spreads."
                    )
            if quotes is None:
                quotes = _fetch(self._data_feed)

            out = {}
            for symbol, q in quotes.items():
                bid = float(q.bid_price) if q.bid_price else None
                ask = float(q.ask_price) if q.ask_price else None
                out[symbol] = Quote(
                    ticker=symbol, bid=bid, ask=ask,
                    ts=getattr(q, "timestamp", None),
                    feed=self._data_feed,
                )
            return out
        except Exception as e:
            # No fabricated prices in live mode
            print(f"[broker] Quote fetch failed for {len(tickers)} tickers ({type(e).__name__})")
            return {}

    async def get_prices(self, tickers: list[str]) -> dict[str, float]:
        """Mid prices, for position sizing and for valuing a position.

        This used to return the *ask* for every ticker regardless of side. That
        overstated the exit price on every sell, so anywhere a sale was valued from
        a quote instead of a fill — `close/{trade_id}`, `close-all`, and the
        exit-price fallback in the rebalancer — realised P&L came out too high by
        roughly the spread. The mid is side-neutral and is the correct reference for
        both sizing and measurement.
        """
        quotes = await self.get_quotes(tickers)
        return {
            ticker: q.mid
            for ticker, q in quotes.items()
            if q.mid is not None and q.mid > 0
        }

    async def cancel_all_orders(self) -> int:
        """Cancel every open order. Rebalancing is cancel-and-replace: the
        planner prices the account as if no orders are in flight, so any
        pending set (e.g. queued pre-market by an earlier click) would
        stack with the new plan and fill on top of it at the open."""
        if self._demo:
            return 0
        client = self._get_client()
        try:
            res = client.cancel_orders()
            return len(res or [])
        except Exception as e:
            raise Unconfirmed("Could not verify pending order cancellation") from e

    async def get_order_fill(self, order_id: str) -> dict | None:
        """Current status and fill data for one order. None if unavailable."""
        if self._demo:
            return None
        try:
            client = self._get_client()
            o = (client.get_order_by_client_id(order_id) if is_intent(order_id)
                 else client.get_order_by_id(order_id))
            return _snapshot(o)
        except Exception as e:
            print(f"[broker] Order lookup failed ({type(e).__name__})")
            return None

    async def has_open_orders(self) -> bool:
        """A failed lookup must interrupt the plan, never mean zero pending."""
        if self._demo:
            return False
        from alpaca.trading.requests import GetOrdersRequest
        from alpaca.trading.enums import QueryOrderStatus
        rows = self._get_client().get_orders(
            filter=GetOrdersRequest(status=QueryOrderStatus.OPEN, limit=1)
        )
        if not isinstance(rows, list):
            raise Unconfirmed("Could not verify open orders")
        return bool(rows)

    async def get_fills(self, max_orders: int = 3000) -> list[dict]:
        """All filled orders from account history, oldest data included via
        pagination. The order log is the ground truth for what actually
        executed at what price — used to backfill trade P&L the DB lost."""
        if self._demo:
            return []
        from alpaca.trading.requests import GetOrdersRequest
        from alpaca.trading.enums import QueryOrderStatus

        client = self._get_client()
        fills: list[dict] = []
        seen_ids: set[str] = set()
        until = None
        while len(fills) < max_orders:
            req = GetOrdersRequest(
                status=QueryOrderStatus.CLOSED, limit=500, until=until, direction="desc"
            )
            orders = client.get_orders(filter=req)
            if not orders:
                break
            for o in orders:
                oid = str(o.id)
                if oid in seen_ids:
                    continue
                seen_ids.add(oid)
                qty = float(o.filled_qty or 0)
                price = float(o.filled_avg_price) if o.filled_avg_price else 0.0
                if qty > 0 and price > 0 and o.filled_at:
                    fills.append({
                        "ticker": o.symbol,
                        "side": str(o.side).split(".")[-1].lower(),  # buy / sell
                        "qty": qty,
                        "price": price,
                        "filled_at": o.filled_at,
                    })
            if len(orders) < 500:
                break
            until = orders[-1].submitted_at
        return fills

    async def get_equity_history(self, period: str = "3M") -> list[dict]:
        """Daily account equity from Alpaca's portfolio-history endpoint —
        used once to backfill the equity_snapshots table for the account's
        life before SIGIL started recording its own."""
        if self._demo:
            return []
        from alpaca.trading.requests import GetPortfolioHistoryRequest

        client = self._get_client()
        history = client.get_portfolio_history(
            GetPortfolioHistoryRequest(period=period, timeframe="1D")
        )
        timestamps = history.timestamp or []
        equities = history.equity or []
        out = []
        for ts, eq in zip(timestamps, equities):
            if eq is None or eq <= 0:
                continue
            out.append({
                "taken_at": datetime.utcfromtimestamp(int(ts)),
                "equity": float(eq),
            })
        return out

    async def is_market_open(self) -> bool:
        """True when the market is open for trading. Fails closed on errors."""
        if self._demo:
            return True
        try:
            client = self._get_client()
            clock = client.get_clock()
            return bool(clock.is_open)
        except Exception as e:
            print(f"[broker] Market clock check failed ({type(e).__name__})")
            return False

    async def seconds_until_market_open(self) -> float | None:
        """Seconds until the next regular-session open; 0 if open now.
        None when the clock can't be read."""
        if self._demo:
            return 0.0
        try:
            clock = self._get_client().get_clock()
            if clock.is_open:
                return 0.0
            return max(0.0, (clock.next_open - clock.timestamp).total_seconds())
        except Exception as e:
            print(f"[broker] Market clock check failed ({type(e).__name__})")
            return None
