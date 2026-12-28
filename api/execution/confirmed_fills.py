"""Whole-share Alpaca paper fills. No broker or application imports."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from math import isfinite
from uuid import UUID, uuid4


TERMINAL = frozenset({"filled", "expired", "rejected", "canceled", "cancelled"})
PENDING = frozenset({
    "new", "accepted", "pending_new", "submitted", "partially_filled", "pending_cancel",
    "done_for_day", "held", "accepted_for_bidding", "stopped", "suspended", "calculated",
})


class Unconfirmed(ValueError):
    """Preserve the previous cumulative totals until the broker confirms them."""


INTENT_PREFIX = "sigil-v3-"


def new_intent():
    return INTENT_PREFIX + uuid4().hex


def is_intent(value):
    if not isinstance(value, str) or not value.startswith(INTENT_PREFIX):
        return False
    suffix = value[len(INTENT_PREFIX):]
    return len(suffix) == 32 and all(c in "0123456789abcdef" for c in suffix)


def status_of(status):
    return str(getattr(status, "value", status)).split(".")[-1].strip().lower()


def order_id(value):
    try:
        key = UUID(str(value))
    except ValueError as exc:
        raise Unconfirmed("Missing or invalid broker order ID") from exc
    if not key.int:
        raise Unconfirmed("Missing broker order ID")
    return str(key)


def amount(value):
    try:
        n = Decimal(str(value))
    except InvalidOperation as exc:
        raise Unconfirmed("Invalid broker number") from exc
    if not n.is_finite() or n < 0 or not isfinite(float(n)):
        raise Unconfirmed("Invalid broker number")
    return n


def fill_delta(rec, info):
    """Derive new quantity and incremental price from two cumulative fills.

    Version 3 stores only what has already been applied to Trade in that same
    transaction. A reply with an average but missing quantity is not a fill.
    """
    if (order_id(info.get("order_id")) != order_id(rec.order_id)
            or amount(info.get("qty")) != rec.shares
            or info.get("ticker") != rec.ticker or info.get("side") != rec.side
            or rec.side not in {"buy", "sell"}):
        raise Unconfirmed("Broker identity mismatch")
    status = status_of(info.get("status"))
    if status not in TERMINAL | PENDING:
        raise Unconfirmed("Unrecognized order status")
    qty = amount(info.get("filled_qty"))
    prior = amount(rec.filled_qty if rec.filled_qty is not None else 0)
    if (qty != int(qty) or prior != int(prior) or not prior <= qty <= rec.shares
            or (status == "filled" and qty != rec.shares)
            or (status == "partially_filled" and not 0 < qty < rec.shares)
            or (status == "rejected" and qty)):
        raise Unconfirmed("Inconsistent cumulative quantity")
    avg = amount(info.get("filled_price") if qty else 0)
    prev = amount(rec.filled_price if prior else 0)
    if (qty and not avg) or (prior and not prev):
        raise Unconfirmed("Missing fill price")
    if qty == prior:
        if avg != prev:
            raise Unconfirmed("Price changed on previously recorded shares")
        return 0, None
    price = (qty * avg - prior * prev) / (qty - prior)
    if price <= 0 or not isfinite(float(price)):
        raise Unconfirmed("Invalid incremental fill price")
    return int(qty - prior), float(price)


def apply_lots(db, trade_type, rows, rec, qty, price, now, drivers=None, regime=None):
    """Write only the delta. rows must be the ticker's open lots in FIFO order."""
    if rec.side == "buy":
        db.add(trade_type(
            opened_at=now, ticker=rec.ticker, side="long", entry_price=price,
            shares=qty, signal_drivers=drivers or {}, regime_at_entry=regime, status="open",
        ))
        return
    if (any(t.side != "long" or not t.shares or t.shares < 0 for t in rows)
            or sum(t.shares for t in rows) < qty):
        raise Unconfirmed("Sale exceeds known long inventory")
    remaining = qty
    for trade in rows:
        if not remaining:
            break
        take = min(trade.shares, remaining)
        if take == trade.shares:
            closed = trade
        else:
            # Preserve the sold part of a trim as a separate realized lot.
            trade.shares -= take
            closed = trade_type(
                ticker=trade.ticker, side=trade.side, shares=take,
                entry_price=trade.entry_price, opened_at=trade.opened_at,
                signal_drivers=trade.signal_drivers, regime_at_entry=trade.regime_at_entry,
            )
            db.add(closed)
        closed.exit_price = price
        closed.closed_at = now
        closed.status = "closed"
        closed.realized_pnl = (round((price - closed.entry_price) * take, 2)
                               if closed.entry_price else None)
        remaining -= take


def arrival_limit(quote, ticker, side, collar, *, now=None):
    """A missing or stale price must never silently select a market order."""
    if (quote is None or quote.ticker != ticker or not quote.ts or not quote.ts.tzinfo
            or side not in {"buy", "sell"} or not 0 <= collar < 1):
        raise Unconfirmed("Missing or invalid arrival quote")
    age = ((now or datetime.now(timezone.utc)) - quote.ts).total_seconds()
    if not -5 <= age <= 60:
        raise Unconfirmed("Stale or future arrival quote")
    bid, ask = amount(quote.bid), amount(quote.ask)
    if not 0 < bid <= ask or not quote.is_reliable:
        raise Unconfirmed("Unusable arrival quote")
    price = round(float(ask)*(1+collar) if side == "buy" else float(bid)*(1-collar), 2)
    if price <= 0 or not isfinite(price):
        raise Unconfirmed("Invalid limit price")
    return price
