"""Offline, long-only paper portfolios. Nothing in this module can place an order.

Signals at a session's close are eligible only at the next supplied open. Marks
and trades use the same adjusted-open series and fractional equivalent units.
The caller is responsible for matching the dates to a complete session calendar.
Missing instructions hold the existing units. An explicit empty target sells all.
"""
from datetime import date
from math import fsum, isfinite
from numbers import Real

import numpy as np


def _number(x):
    return isinstance(x, Real) and not isinstance(x, bool) and isfinite(x)


def _validate(dates, names, opens, decisions, starting, bps):
    if not _number(starting) or starting <= 0 or not _number(bps) or not 0 <= bps < 10_000:
        raise ValueError("Need positive starting cash and a one-sided cost in [0, 10000) bps")
    if (not dates or not all(isinstance(d, str) and date.fromisoformat(d).isoformat() == d
                             for d in dates) or sorted(set(dates)) != list(dates)):
        raise ValueError("Expected unique ISO dates in ascending order")
    if (not names or names[-1] != "SPY" or len(set(names)) != len(names)
            or any(not isinstance(n, str) or not n.strip() for n in names)):
        raise ValueError("Expected unique tickers with SPY last")
    x = np.asarray(opens)
    if (x.dtype.kind not in "fiu" or x.shape != (len(dates), len(names))
            or not np.isfinite(x).all() or np.any(x <= 0)):
        raise ValueError("Provide finite positive adjusted opens for all names and dates")
    if not isinstance(decisions, dict) or set(decisions) - set(dates):
        raise ValueError("Decision dates must match supplied sessions")
    initial = decisions.get(dates[0])
    if not isinstance(initial, dict) or initial.get("spy") != {"SPY": 1.0}:
        raise ValueError("Provide the fully invested spy benchmark on the first close")
    if any(not isinstance(s, str) or not s.strip() for s in initial):
        raise ValueError("Invalid strategy id")
    for d, instructions in decisions.items():
        if not isinstance(instructions, dict) or set(instructions) - set(initial):
            raise ValueError("Declare all portfolios on the first close")
        if d != dates[0] and "spy" in instructions:
            raise ValueError("The spy benchmark is bought once and held")
        for target in instructions.values():
            if (not isinstance(target, dict) or set(target) - set(names)
                    or any(not _number(w) or not 0 <= w <= 1 for w in target.values())
                    or fsum(target.values()) > 1 + 1e-12):
                raise ValueError("Expected known tickers and nonnegative unlevered weights")
    return x.astype(float, copy=False)


def _sizing(pre, values, target, fee):
    """Size targets against equity AFTER fees, including both buys and sales.

    Solve E + fee * sum(abs(target * E - current value)) = pre. The left side
    increases strictly for unlevered portfolios and fee < 100%. Use a lower
    bound to avoid financing the fee out of negative cash.
    """
    if fee == 0:
        return target * pre
    lo, hi = 0., pre
    for _ in range(55):
        mid = (lo + hi) / 2
        if mid + fee * np.abs(target * mid - values).sum() > pre:
            hi = mid
        else:
            lo = mid
    return target * lo


def _portfolio(dates, names, prices, decisions, strategy, starting, fee):
    cash = peak = starting
    qty = np.zeros(len(names))
    basis = np.zeros(len(names))
    trades, curve, exposure, omitted = [], [], [], []
    drawdown = 0.
    for t, (d, p) in enumerate(zip(dates, prices)):
        instruction = decisions.get(dates[t-1], {}).get(strategy) if t else None
        if instruction is not None:
            target = np.array([float(instruction.get(n, 0)) for n in names])
            target /= max(1., fsum(target))
            values = qty * p
            pre = float(cash + values.sum())
            wanted = _sizing(pre, values, target, fee) / p
            delta = (wanted - qty) * p
            negligible = pre * 1e-14
            # Complete sales first. Never buy on credit or charge for float noise.
            for j in [*np.flatnonzero(delta < -negligible), *np.flatnonzero(delta > negligible)]:
                change = float(wanted[j] - qty[j])
                value = abs(change) * float(p[j])
                cost = value * fee
                pnl = 0.
                if change < 0:
                    reason = "EXIT" if target[j] == 0 else "TRIM"
                    removed = float(basis[j]) * (-change / float(qty[j]))
                    basis[j] -= removed
                    pnl = value - cost - removed
                    cash += value - cost
                else:
                    reason = "OPEN" if qty[j] == 0 else "ADD"
                    basis[j] += value + cost
                    cash -= value + cost
                qty[j] = wanted[j]
                if cash < -pre * 1e-11:
                    raise ArithmeticError("Rebalance exceeded available cash")
                cash = max(cash, 0.)
                trades.append({
                    "strategy": strategy, "decisionDate": dates[t-1], "date": d,
                    "ticker": names[j], "side": "BUY" if change > 0 else "SELL",
                    "reason": reason, "price": float(p[j]), "units": abs(change),
                    "notional": value, "cost": cost, "turnoverPct": 100 * value / pre,
                    "targetWeight": float(target[j]), "realized": pnl, "cashAfter": cash,
                    "unitsAfter": float(qty[j]), "basisAfter": float(basis[j]),
                })
        invested = float(qty @ p)
        equity = cash + invested
        if not isfinite(equity) or equity <= 0:
            raise ArithmeticError("Invalid portfolio mark")
        curve.append(equity)
        peak = max(peak, equity)
        drawdown = max(drawdown, 100 * (1 - equity / peak))
        if 0 < t < len(dates)-1:
            exposure.append(100 * invested / equity)
            # Hindsight only. These diagnostic results never feed the decisions.
            candidates = np.flatnonzero(qty[:-1] == 0)
            if len(candidates):
                gross = prices[t+1, candidates] / p[candidates] - 1
                k = int(np.argmax(gross))
                omitted.append((names[candidates[k]], float(100 * gross[k])))
            else:
                omitted.append((None, None))

    positions = [{"ticker": names[j], "units": float(qty[j]), "weight": float(v / equity),
                  "value": float(v), "basis": float(basis[j]), "unrealized": float(v - basis[j])}
                 for j, v in enumerate(qty * prices[-1]) if qty[j] > 0]
    realized = fsum(r["realized"] for r in trades)
    unrealized = fsum(r["unrealized"] for r in positions)
    if abs(realized + unrealized - (equity - starting)) > 1e-9 * max(starting, equity):
        raise ArithmeticError("Portfolio P&L did not reconcile")
    stats = {"strategy": strategy, "equity": equity, "returnPct": 100 * (equity / starting - 1),
             "cash": cash, "maxDrawdownPct": drawdown, "trades": len(trades),
             "turnoverPct": fsum(r["turnoverPct"] for r in trades),
             "cost": fsum(r["cost"] for r in trades), "realized": realized,
             "unrealized": unrealized,
             "avgExposurePct": fsum(exposure) / len(exposure) if exposure else None}
    return stats, trades, curve, positions, omitted


def run(dates, names, opens, decisions, starting=10000.0, bps=10.0):
    """Return plain JSON data. Max drawdown is positive magnitude at observed opens.

    Equity curves include costs at the current open and start in cash. Turnover is
    cumulative traded notional / pre-trade capital across all sides. Cost basis
    includes purchase costs. No implicit selling at the final mark. Average
    exposure uses holding intervals after the first possible fill. Interval
    opportunity estimates are noncompounded percentage points versus the same
    fee-paying SPY book. Upside missed and downside saved are each bounded by
    the corresponding benchmark move. The best omitted stock is an ex-post,
    pre-cost diagnostic.
    """
    p = _validate(dates, names, opens, decisions, starting, bps)
    starting, bps = float(starting), float(bps)
    stats, curves, positions, ledger, intervals = {}, {}, {}, [], []
    for s in ["spy", *sorted(k for k in decisions[dates[0]] if k != "spy")]:
        row, trades, curve, holds, omitted = _portfolio(
            dates, names, p, decisions, s, starting, bps / 10000.)
        stats[s], curves[s], positions[s] = row, curve, holds
        ledger.extend(trades)
        row["vsSpyPp"] = row["returnPct"] - stats["spy"]["returnPct"]
        row["missedUpsidePp"] = row["downsideSavedPp"] = 0.
        reference = curves["spy"]
        for j in range(1, len(dates)):
            r = 100 * (curve[j] / curve[j-1] - 1)
            benchmark = 100 * (reference[j] / reference[j-1] - 1)
            missed = max(0., benchmark - r)
            saved = max(0., min(r, 0.) - benchmark) if benchmark < 0 else 0.
            ticker, best = omitted[j-2] if j >= 2 else (None, None)
            if benchmark > 0:
                row["missedUpsidePp"] += min(missed, benchmark)
            row["downsideSavedPp"] += saved
            intervals.append({"strategy": s, "from": dates[j-1], "to": dates[j],
                              "returnPct": r, "spyReturnPct": benchmark,
                              "missedVsSpyPp": missed, "downsideSavedPp": saved,
                              "bestOmittedTicker": ticker, "bestOmittedPct": best})
    # Stable date ordering preserves the cash ledger's sell-before-buy order.
    ledger.sort(key=lambda r: r["date"])
    intervals.sort(key=lambda r: r["from"])
    standings = sorted(stats.values(), key=lambda r: (-r["equity"], r["strategy"]))
    pending = {s: {n: float(w) for n, w in target.items()}
               for s, target in decisions.get(dates[-1], {}).items()}
    return {"paperOnly": True, "dates": list(dates), "names": list(names),
            "starting": starting, "bps": bps, "standings": standings, "ledger": ledger,
            "curves": curves, "intervals": intervals, "positions": positions, "pending": pending}
