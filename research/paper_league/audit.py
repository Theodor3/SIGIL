"""Reconcile a sanitized, single-deposit, long-only paper snapshot offline.

Realized P&L is gross FIFO. Cash adjustments appear once, at account level.
Broker cost bases may follow a different convention and are left intact.
"""
from collections import defaultdict, deque
from datetime import datetime
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo


def _number(value):
    try:
        result = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError("Invalid number") from exc
    if not result.is_finite():
        raise ValueError("Non-finite number")
    return result


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _time(stamp):
    ts = datetime.fromisoformat(stamp)
    _require(ts.tzinfo is not None, "Fill and order times must include offsets")
    return ts


def _curve(history, spy, first_day, starting):
    # The daily timestamp can be midnight UTC on the following day.
    eastern = ZoneInfo("America/New_York")
    rows = [(datetime.fromtimestamp(t, eastern).date().isoformat(), _number(v))
            for t, v in history]
    _require(rows and [d for d, _ in rows] == sorted({d for d, _ in rows}),
             "Expected unique, ordered daily marks in New York")
    base = max((i for i, (d, _) in enumerate(rows) if d < first_day), default=-1)
    _require(0 <= base < len(rows) - 1 and rows[base][1] == starting,
             "Missing initial close before first paper fill")
    rows = rows[base:]
    _require([d for d, _ in rows] == sorted(d for d in spy if rows[0][0] <= d <= rows[-1][0]),
             "Paper and SPY sessions differ")
    closes = [_number(spy[d][1]) for d, _ in rows]
    _require(min(closes) > 0, "Invalid SPY close")
    return [{"date": d, "equity": float(e), "spy": float(starting * price / closes[0])}
            for (d, e), price in zip(rows, closes, strict=True)]


def review(record, spy):
    """Return JSON-ready audit totals, order P&L, holdings and indexed history.

    Input uses anonymous seq keys joining orders to executions. The comparison
    begins at the final historical close before the first fill. The point-in-time
    account snapshot is separate from the historical closing series.
    """
    orders = {o["seq"]: o for o in record["orders"]}
    _require(len(orders) == len(record["orders"]), "Duplicate order")
    deposits, fills = [], []
    adjustments = {"FEE": Decimal(0), "DIV": Decimal(0), "WH": Decimal(0)}
    for activity in record["activities"]:
        kind = activity["activity_type"]
        if kind == "FILL":
            fills.append((_time(activity["transaction_time"]), activity))
        elif kind == "JNLC":
            deposits.append(_number(activity["net_amount"]))
        elif kind in adjustments:
            adjustments[kind] += _number(activity["net_amount"])
        else:
            raise ValueError("Unsupported adjustment or corporate action")
    _require(len(deposits) == 1 and deposits[0] > 0 and fills, "Expected one deposit and fills")
    starting = deposits[0]
    fills.sort(key=lambda item: item[0])
    lots = defaultdict(deque)
    qty, notional, realized = (defaultdict(Decimal) for _ in range(3))
    counts = defaultdict(int)
    for stamp, f in fills:
        key, symbol, side = f["seq"], f["symbol"], f["side"]
        o = orders.get(key)
        _require(o and o["symbol"] == symbol and o["side"] == side and side in ("buy", "sell"),
                 "Execution does not match order")
        _require(o["status"] == "filled" and _time(o["submitted_at"]) <= stamp <= _time(o["filled_at"]),
                 "Unexpected partial fill, order status or timestamp")
        q, price = _number(f["qty"]), _number(f["price"])
        _require(q > 0 and price > 0, "Invalid execution")
        counts[key] += 1
        qty[key] += q
        notional[key] += q * price
        queue = lots[symbol]
        if side == "buy":
            queue.append([q, price])
        else:
            while q:
                _require(queue, "Sale exceeds available inventory")
                used = min(q, queue[0][0])
                realized[key] += used * (price - queue[0][1])
                q -= used
                queue[0][0] -= used
                if not queue[0][0]:
                    queue.popleft()

    trades, buys, sells = [], Decimal(0), Decimal(0)
    for key, o in orders.items():
        _require(_number(o["qty"]) > 0 and qty[key] == _number(o["filled_qty"]),
                 "Order quantity mismatch")
        if o["status"] == "expired":
            _require(not qty[key], "Expected an unfilled expiry")
        else:
            _require(o["status"] == "filled" and qty[key] == _number(o["qty"]),
                     "Expected a complete order")
            # Broker average prices are reported to six decimals.
            _require(abs(notional[key] / qty[key] - _number(o["filled_avg_price"])) <= Decimal("0.000001"),
                     "Average price mismatch")
        if o["side"] == "buy":
            buys += notional[key]
        else:
            sells += notional[key]
        trades.append({**o, "notional": float(notional[key]), "fillCount": counts[key],
                       "realized": float(realized[key])})

    holdings, market, unrealized = [], Decimal(0), Decimal(0)
    for p in record["positions"]:
        queue = lots.pop(p["symbol"], None)
        _require(p["side"] == "long" and queue and sum(q for q, _ in queue) == _number(p["qty"]),
                 "Position quantity mismatch")
        basis = sum(q * cost for q, cost in queue)
        value = _number(p["market_value"])
        _require(value == _number(p["current_price"]) * _number(p["qty"]),
                 "Position valuation mismatch")
        market += value
        unrealized += value - basis
        holdings.append({**p, "fifoBasis": float(basis), "fifoUnrealized": float(value - basis)})
    _require(not any(lots.values()), "Unreported holding")
    adj = sum(adjustments.values())
    cash = starting + sells - buys + adj
    equity = cash + market
    booked = sum(realized.values())
    a = record["account"]
    _require(cash == _number(a["cash"]), "Cash mismatch")
    _require(market == _number(a["long_market_value"]) and not _number(a["short_market_value"]),
             "Market value mismatch")
    _require(equity == _number(a["equity"]) == starting + booked + unrealized + adj,
             "Account equity or P&L mismatch")
    first_day = fills[0][0].astimezone(ZoneInfo("America/New_York")).date().isoformat()
    return {"starting": float(starting), "realized": float(booked), "unrealized": float(unrealized),
            "buys": float(buys), "sells": float(sells), "fills": len(fills),
            "adjustments": {k: float(v) for k, v in adjustments.items()},
            "cash": float(cash), "equity": float(equity), "orders": trades, "positions": holdings,
            "curve": _curve(record["history"], spy, first_day, starting)}


def after_last_fill(report, marks, delays=(15, 21), bps=10):
    """Estimate open-stock contributions with one adjusted daily data vintage.

    Restrict to the last fill day's close onward, with unchanged quantities.
    This is a price proxy, never a replacement for broker P&L. No added
    dividends on top of adjusted marks. Days are completed sessions, then
    a hypothetical sale at the following open. Idle cash is unchanged.
    """
    eastern = ZoneInfo("America/New_York")
    last = max(_time(o["filled_at"]) for o in report["orders"] if o["fillCount"])
    start = last.astimezone(eastern).date().isoformat()
    curve = [r for r in report["curve"] if r["date"] >= start]
    _require(len(curve) > 1 and curve[0]["date"] == start, "No post-fill comparison window")
    _require(0 <= bps < 10000 and all(type(n) is int and 0 <= n < len(curve)-1 for n in delays),
             "Need next-session observations and a valid selling cost")
    finish = curve[-1]["date"]
    observed = curve[-1]["equity"] - curve[0]["equity"]
    moves, hold = {}, 0.
    cash = {n:0. for n in delays}
    for position in report["positions"]:
        name, qty = position["symbol"], float(position["qty"])
        prices = marks.get(name, {})
        _require(all(row["date"] in prices and len(prices[row["date"]]) == 2
                     and all(_number(v) > 0 for v in prices[row["date"]]) for row in curve),
                 "Missing or invalid adjusted marks for held stock")
        hold += qty * float(prices[finish][1])
        moves[name] = qty * (float(prices[finish][1]) - float(prices[start][1]))
        for n in cash:
            cash[n] += qty * float(prices[curve[n+1]["date"]][0]) * (1 - bps/10000)
    return {"from": start, "to": finish, "sessions": len(curve)-1, "contributions": moves,
            "brokerChange": observed, "unassigned": observed - sum(moves.values()),
            "cashTests": [{"delay": n, "sellDate": curve[n+1]["date"],
                           "vsHolding": v - hold} for n, v in cash.items()]}
