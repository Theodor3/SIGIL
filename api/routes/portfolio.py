"""Portfolio & trading API routes."""
from __future__ import annotations

import asyncio
from datetime import datetime
from math import isfinite

from fastapi import APIRouter, Depends
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.config.settings import settings
from api.db import get_db
from api.db.models import Trade
from api.db.state import set_state
from api.execution.alpaca_broker import AlpacaBroker
from api.execution.confirmed_fills import TERMINAL, Unconfirmed, amount, arrival_limit, new_intent
from api.execution.rebalancer import compute_rebalance
from api.model.portfolio_inputs import UnsafePortfolioRun, latest_inputs, still_current

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])

_broker = AlpacaBroker()
_rebalance_lock = asyncio.Lock()


@router.get("")
async def get_portfolio(db: AsyncSession = Depends(get_db)):
    """Full portfolio snapshot — account, positions, trades, sector exposure."""
    account = await _broker.get_account()
    positions = await _broker.get_positions()

    # Open trades from DB
    open_trades_q = await db.execute(
        select(Trade).where(Trade.status == "open").order_by(Trade.opened_at.desc())
    )
    open_trades = [
        {
            "id": t.id,
            "ticker": t.ticker,
            "side": t.side,
            "shares": t.shares,
            "entry_price": t.entry_price,
            "opened_at": t.opened_at.isoformat(),
            "signal_drivers": t.signal_drivers,
            "regime_at_entry": t.regime_at_entry,
        }
        for t in open_trades_q.scalars().all()
    ]

    # Closed trades
    closed_trades_q = await db.execute(
        select(Trade).where(Trade.status == "closed").order_by(Trade.closed_at.desc()).limit(50)
    )
    closed_trades = [
        {
            "id": t.id,
            "ticker": t.ticker,
            "side": t.side,
            "shares": t.shares,
            "entry_price": t.entry_price,
            "exit_price": t.exit_price,
            "realized_pnl": t.realized_pnl,
            "opened_at": t.opened_at.isoformat(),
            "closed_at": t.closed_at.isoformat() if t.closed_at else None,
        }
        for t in closed_trades_q.scalars().all()
    ]

    # Sector exposure from positions. Sectors come from the persisted screening
    # cache (api/data/sectors), not the 10-minute company cache that used to leave
    # every position "Unknown" outside the few minutes after a pipeline run.
    from api.data.sectors import load_sector_map
    sector_exposure: dict[str, float] = {}
    total_value = account.portfolio_value or 1
    resolved_sectors = await load_sector_map(db, [p.ticker for p in positions])
    for pos in positions:
        sector = resolved_sectors.get(pos.ticker) or "Unknown"
        pct = (pos.market_value / total_value) * 100 if total_value else 0
        sector_exposure[sector] = sector_exposure.get(sector, 0) + pct

    # Aggregates over ALL closed trades, not just the 50 shown — and an
    # account-level P&L (equity vs starting capital) that no bookkeeping
    # bug can distort. Win rate counts only trades with a recorded P&L.
    from api.config.settings import settings as app_settings
    agg_q = await db.execute(
        select(
            func.count(Trade.id),
            func.coalesce(func.sum(Trade.realized_pnl), 0.0),
            func.count(Trade.realized_pnl),
            func.sum(case((Trade.realized_pnl > 0, 1), else_=0)),
        ).where(Trade.status == "closed")
    )
    closed_count, total_realized_pnl, graded_count, win_count = agg_q.one()
    total_realized_pnl = round(total_realized_pnl or 0, 2)
    win_rate = (win_count or 0) / graded_count if graded_count else 0
    account_pnl = (
        round(account.equity - app_settings.paper_starting_equity, 2)
        if not _broker.is_demo else 0.0
    )

    return {
        "account": {
            "equity": account.equity,
            "cash": account.cash,
            "buying_power": account.buying_power,
            "portfolio_value": account.portfolio_value,
            "is_demo": _broker.is_demo,
        },
        "positions": [
            {
                "ticker": p.ticker,
                "qty": p.qty,
                "side": p.side,
                "avg_entry": p.avg_entry,
                "current_price": p.current_price,
                "market_value": p.market_value,
                "unrealized_pnl": p.unrealized_pnl,
                "unrealized_pnl_pct": p.unrealized_pnl_pct,
            }
            for p in positions
        ],
        "open_trades": open_trades,
        "closed_trades": closed_trades,
        "sector_exposure": sector_exposure,
        "stats": {
            "total_trades": len(open_trades) + closed_count,
            "open_count": len(open_trades),
            "closed_count": closed_count,
            # Trades with a recorded P&L. Below closed_count when a row closed
            # without an exit price — win_rate and total_realized_pnl are over
            # this, so the UI needs it to label those figures honestly.
            "graded_count": graded_count,
            "total_realized_pnl": total_realized_pnl,
            "account_pnl": account_pnl,
            "win_rate": win_rate,
        },
    }


@router.post("/generate-targets")
async def generate_targets(db: AsyncSession = Depends(get_db)):
    """Generate portfolio targets from latest pipeline run."""
    from api.model.portfolio import construct_portfolio

    try:
        inputs = await latest_inputs(db)
    except UnsafePortfolioRun as exc:
        return {"error": str(exc), "targets": []}

    scored, tickers = inputs.scored, inputs.candidates
    account = await _broker.get_account()
    if not isfinite(account.equity) or account.equity <= 0:
        return {"error": "Invalid account equity", "targets": []}
    prices = await _broker.get_prices(tickers)
    if any(not prices.get(t) or not isfinite(prices[t]) or prices[t] <= 0 for t in tickers):
        return {"error": "Incomplete candidate prices", "targets": []}

    from api.data.sectors import sectors_for_construction
    sectors = await sectors_for_construction(db, tickers)

    targets = construct_portfolio(scored, account.equity, prices, sectors)
    if not targets or not await still_current(db, inputs):
        return {"error": "Empty targets or changed run or watchlist", "targets": []}

    return {
        "run_id": inputs.run_id,
        "capital": account.equity,
        "is_demo": _broker.is_demo,
        "targets": [
            {
                "ticker": t.ticker,
                "weight": t.weight,
                "shares": t.shares,
                "side": t.side,
                "final_score": t.final_score,
                "confidence": t.confidence,
                "signal_scores": t.signal_scores,
            }
            for t in targets
        ],
    }


@router.post("/execute")
async def execute_targets(db: AsyncSession = Depends(get_db)):
    """Execute portfolio targets via the diff-based rebalancer.

    The old implementation bought every target sized off full equity with no
    sells and no cash cap — repeated clicks stacked positions on margin. The
    rebalancer trades only the diff and respects available cash.
    """
    return await rebalance_execute(db)


async def reconcile_trades(db: AsyncSession, *, expected_positions=None) -> dict:
    """Apply confirmed fills, then report inventory drift without inventing exits."""
    if _broker.is_demo:
        return {"closed": 0, "reduced": 0, "skipped": "demo mode"}

    from api.tracker.execution import reconcile_executions
    result = await reconcile_executions(db, _broker)
    broker_qty = {p.ticker: p.qty for p in await _broker.get_positions()}
    ledger_qty = {}
    open_q = await db.execute(select(Trade).where(Trade.status == "open"))
    for trade in open_q.scalars().all():
        ledger_qty[trade.ticker] = ledger_qty.get(trade.ticker, 0) + (trade.shares or 0)
    mismatches = [
        {"ticker": t, "broker": broker_qty.get(t, 0), "ledger": ledger_qty.get(t, 0)}
        for t in sorted(broker_qty.keys() | ledger_qty.keys())
        if broker_qty.get(t, 0) != ledger_qty.get(t, 0) or broker_qty.get(t, 0) < 0
    ]
    changed = expected_positions is not None and broker_qty != {
        symbol: pos["shares"] for symbol, pos in expected_positions.items()
    }
    return {**result, "closed": 0, "reduced": 0, "mismatches": mismatches,
            "changed_since_plan": changed}


@router.post("/reconcile")
async def reconcile_endpoint(db: AsyncSession = Depends(get_db)):
    """Manually sync open trades to actual broker positions."""
    return await reconcile_trades(db)


async def rebuild_closed_trades(db: AsyncSession) -> dict:
    """The legacy order summary omits partial expiries without a filled_at."""
    from api.db.models import OrderExecution
    if _rebalance_lock.locked():
        return {"rebuilt": 0, "error": "Cannot rebuild during paper execution"}
    async with _rebalance_lock:
        tracked = await db.execute(
            select(OrderExecution).where(OrderExecution.measurement_version >= 3).limit(1)
        )
        if tracked.scalar_one_or_none() is not None:
            return {"rebuilt": 0, "error": "Legacy rebuild disabled for the confirmed-fill ledger"}
        return await _rebuild_legacy_closed_trades(db)


async def _rebuild_legacy_closed_trades(db: AsyncSession) -> dict:
    """Rebuild closed-trade history from the broker's fill log.

    The legacy closed rows are unreliable: duplicate phantom lots from the
    old execute path, entry prices from fake quotes, and P&L computed from
    missing fills. Individual repair is impossible because those rows never
    mapped to real executions. Instead, FIFO-match actual buy fills against
    actual sell fills and emit true round-trips with real entry and exit
    prices. Existing closed rows are marked status="void" (kept for audit,
    invisible to the UI and stats), then replaced.

    Re-runnable: each run deletes its own previous reconstruction, voids
    whatever other closed rows accumulated since (kept for audit), and
    rewrites the complete fill-derived history — the ledger converges to
    broker truth no matter how mangled the rows in between got.
    """
    if _broker.is_demo:
        return {"rebuilt": 0, "skipped": "demo mode"}

    fills = await _broker.get_fills(max_orders=10_000)
    if not fills:
        return {"rebuilt": 0, "skipped": "no fill history"}
    fills.sort(key=lambda f: f["filled_at"])

    # FIFO match: buys stack up as open lots, sells consume them oldest-first
    open_lots: dict[str, list[dict]] = {}
    round_trips: list[dict] = []
    for f in fills:
        if f["side"] == "buy":
            open_lots.setdefault(f["ticker"], []).append(
                {"qty": f["qty"], "price": f["price"], "at": f["filled_at"]}
            )
            continue
        remaining = f["qty"]
        lots = open_lots.get(f["ticker"], [])
        while remaining > 0 and lots:
            lot = lots[0]
            take = min(lot["qty"], remaining)
            round_trips.append({
                "ticker": f["ticker"],
                "shares": take,
                "entry_price": lot["price"],
                "exit_price": f["price"],
                "opened_at": lot["at"],
                "closed_at": f["filled_at"],
                "pnl": round((f["price"] - lot["price"]) * take, 2),
            })
            lot["qty"] -= take
            remaining -= take
            if lot["qty"] <= 0:
                lots.pop(0)
        # remaining > 0 with no lots = sell without a recorded buy; skip —
        # P&L is unknowable without an entry

    # Drop the previous reconstruction (re-derived below), void everything
    # else that closed since — those rows never reliably mapped to fills
    from sqlalchemy import delete as sa_delete
    await db.execute(
        sa_delete(Trade).where(
            Trade.status.in_(("closed", "void")),
            Trade.regime_at_entry == "reconstructed",
        )
    )
    closed_q = await db.execute(select(Trade).where(Trade.status == "closed"))
    voided = 0
    for trade in closed_q.scalars().all():
        trade.status = "void"
        voided += 1

    for rt in round_trips:
        db.add(Trade(
            opened_at=rt["opened_at"].replace(tzinfo=None),
            closed_at=rt["closed_at"].replace(tzinfo=None),
            ticker=rt["ticker"],
            side="long",
            entry_price=round(rt["entry_price"], 4),
            exit_price=round(rt["exit_price"], 4),
            shares=int(rt["shares"]),
            realized_pnl=rt["pnl"],
            signal_drivers={},
            regime_at_entry="reconstructed",
            status="closed",
        ))

    await db.commit()
    total_pnl = round(sum(rt["pnl"] for rt in round_trips), 2)
    print(f"[rebuild] Voided {voided} legacy closed trades, wrote {len(round_trips)} "
          f"fill-derived round-trips (realized P&L {total_pnl:+.2f})")
    return {"rebuilt": len(round_trips), "voided": voided, "realized_pnl": total_pnl}


@router.post("/rebuild-closed-trades")
async def rebuild_closed_trades_endpoint(db: AsyncSession = Depends(get_db)):
    """Rebuild closed-trade history from broker fills."""
    return await rebuild_closed_trades(db)


@router.post("/reset-account-history")
async def reset_account_history(db: AsyncSession = Depends(get_db)):
    """Fresh-broker-account reset: wipe every table coupled to the old
    account (trades, equity snapshots, order executions) while keeping all
    signal science — predictions, evaluations, and context snapshots are
    account-independent. Run once right after swapping Alpaca keys."""
    from sqlalchemy import delete as sa_delete
    from api.db.models import EquitySnapshot, OrderExecution

    counts = {}
    for label, model in (
        ("trades", Trade),
        ("equity_snapshots", EquitySnapshot),
        ("order_executions", OrderExecution),
    ):
        res = await db.execute(sa_delete(model))
        counts[label] = res.rowcount or 0
    await db.commit()

    # last_rebalance_at is deliberately left alone: the previous stamp keeps
    # the normal daily cadence, so the fresh account's first buys go out at
    # the next scheduled after-open rebalance instead of being pushed a day

    return {"reset": counts, "note": "Old account history cleared; signal "
            "predictions/evaluations/context snapshots untouched."}


def _max_drawdown_pct(equities: list[float]) -> float:
    peak = float("-inf")
    worst = 0.0
    for e in equities:
        peak = max(peak, e)
        if peak > 0:
            worst = min(worst, (e - peak) / peak)
    return round(worst * 100, 2)


async def _spy_series(start_date, end_date) -> tuple[list, list] | None:
    """Daily SPY closes for the benchmark overlay, cached for an hour."""
    from api import cache as app_cache
    key = f"equity_spy:{start_date}:{end_date}"
    cached = app_cache.get(key)
    if cached is not None:
        return cached
    import asyncio as _asyncio
    from api.tracker.evaluator import _download_history_sync
    loop = _asyncio.get_running_loop()
    history = await loop.run_in_executor(
        None, _download_history_sync, ["SPY"], start_date, end_date
    )
    series = history.get("SPY")
    if series:
        app_cache.set(key, series, ttl=3600)
    return series


@router.get("/execution-quality")
async def get_execution_quality(days: int = 30, db: AsyncSession = Depends(get_db)):
    """Report recorded costs. Viewing this page must not mutate the trade ledger."""
    from api.tracker.execution import execution_quality
    return await execution_quality(db, days=days)


@router.get("/risk-metrics")
async def risk_metrics(db: AsyncSession = Depends(get_db)):
    """Sharpe and Sortino over the full equity snapshot record.

    Computed across all history rather than a trailing window — the sample is
    the binding constraint, not staleness. Both values come back null until
    there are enough daily returns to annualise; see api/model/risk_metrics.py.
    """
    from api.db.models import EquitySnapshot
    from api.model.risk_metrics import compute, daily_closes, risk_free_annual

    rows = (
        await db.execute(
            select(EquitySnapshot).order_by(EquitySnapshot.taken_at.asc())
        )
    ).scalars().all()
    rf_annual, rf_source = await risk_free_annual()
    return compute(daily_closes(rows), rf_annual, rf_source)


@router.get("/equity-history")
async def equity_history(days: int = 30, db: AsyncSession = Depends(get_db)):
    """Equity curve with SPY-equivalent benchmark and summary stats.

    days <= 0 returns the full history. Stats are computed server-side from
    the same series the chart renders, so they can never disagree.
    """
    from datetime import timedelta as _td
    from api.db.models import EquitySnapshot
    from api.tracker.evaluator import _price_on_or_before

    q = select(EquitySnapshot).order_by(EquitySnapshot.taken_at.asc())
    if days > 0:
        q = q.where(EquitySnapshot.taken_at >= datetime.utcnow() - _td(days=days))
    rows = (await db.execute(q)).scalars().all()
    if not rows:
        return {"points": [], "stats": None}

    # SPY overlay: normalized to the window's starting equity — the
    # "should have just bought SPY" line. Omitted if Yahoo is down.
    spy = None
    try:
        spy = await _spy_series(
            rows[0].taken_at.date() - _td(days=5), rows[-1].taken_at.date()
        )
    except Exception as e:
        print(f"[equity] SPY benchmark unavailable: {e}")

    first_equity = rows[0].equity
    spy_base = None
    if spy:
        base = _price_on_or_before(spy, rows[0].taken_at.date())
        spy_base = base[1] if base else None

    points = []
    last_spy_equiv = None
    for r in rows:
        point = {
            "t": r.taken_at.isoformat(),
            "equity": round(r.equity, 2),
            "cash": round(r.cash, 2) if r.cash is not None else None,
            "regime": r.regime_id,
        }
        if spy and spy_base:
            px = _price_on_or_before(spy, r.taken_at.date())
            if px:
                last_spy_equiv = round(first_equity * (px[1] / spy_base), 2)
        point["spy"] = last_spy_equiv
        points.append(point)

    last_equity = rows[-1].equity
    return_pct = round((last_equity / first_equity - 1) * 100, 2) if first_equity else 0
    spy_return_pct = None
    if last_spy_equiv and first_equity:
        spy_return_pct = round((last_spy_equiv / first_equity - 1) * 100, 2)

    return {
        "points": points,
        "stats": {
            "start": rows[0].taken_at.isoformat(),
            "end": rows[-1].taken_at.isoformat(),
            "return_pct": return_pct,
            "max_drawdown_pct": _max_drawdown_pct([r.equity for r in rows]),
            "spy_return_pct": spy_return_pct,
            "vs_spy_pct": (
                round(return_pct - spy_return_pct, 2)
                if spy_return_pct is not None else None
            ),
        },
    }


@router.post("/close/{trade_id}")
async def close_trade(trade_id: int, db: AsyncSession = Depends(get_db)):
    """A local quote is not evidence of a paper sale."""
    return {"error": "Ledger-only close disabled. A confirmed paper sell fill is required."}


@router.post("/close-all")
async def close_all_trades(db: AsyncSession = Depends(get_db)):
    """Never mark unsold positions closed or generate new orders from this route."""
    return {"error": "Ledger-only closes disabled. Confirmed paper sell fills are required.", "closed": 0}


async def _build_rebalance_inputs(db: AsyncSession):
    """Select one run. Never fall back to an older book on rejection."""
    try:
        inputs = await latest_inputs(db)
    except UnsafePortfolioRun as exc:
        return None, str(exc)
    result, error = await _price_rebalance(db, inputs)
    if error:
        return None, error
    # No automatic retry or cancellation while an interrupted send is unresolved.
    from api.db.models import OrderExecution
    outstanding = await db.execute(
        select(OrderExecution)
        .where(OrderExecution.measurement_version == 3, ~OrderExecution.status.in_(TERMINAL))
        .limit(1)
    )
    if outstanding.scalar_one_or_none() is not None:
        return None, "Paper order pending. Reconcile the previous order before a new plan."
    return result, None


async def _price_rebalance(db, inputs):
    """Price the pinned run again after a pending-order cancellation."""
    from api.model.portfolio import construct_portfolio

    scored, eligible_tickers = inputs.scored, inputs.candidates
    regime = inputs.regime
    account = await _broker.get_account()
    if (not isfinite(account.equity) or account.equity <= 0
            or not isfinite(account.portfolio_value) or account.portfolio_value <= 0
            or not isfinite(account.cash)):
        return None, "Invalid account values"
    positions = await _broker.get_positions()
    held_tickers = [p.ticker for p in positions]
    # A symbol omitted from both targets and ranks means a forced exit to
    # the planner. A research exclusion is never an instruction to sell.
    if (inputs.watch | inputs.captured_watch).intersection(held_tickers):
        return None, "A held position is excluded by the research watchlist"
    all_tickers = list(set(eligible_tickers + held_tickers))
    # Keep the two-sided quotes, not just the mid: these are the decision-point
    # reference the shortfall decomposition measures delay against, and the sell-side
    # limit collar needs the bid.
    quotes = await _broker.get_quotes(all_tickers) if all_tickers else {}
    prices = {t: q.mid for t, q in quotes.items() if q.mid and isfinite(q.mid) and q.mid > 0}
    if not all(t in prices for t in eligible_tickers):
        return None, "Incomplete candidate quotes"

    from api.data.sectors import sectors_for_construction
    sectors = await sectors_for_construction(db, eligible_tickers)

    targets = construct_portfolio(scored, account.equity, prices, sectors)
    target_weights = {t.ticker: t.weight for t in targets}
    if not target_weights or not any(weight > 0 for weight in target_weights.values()):
        return None, "No executable portfolio targets"

    current_positions = {
        p.ticker: {"shares": p.qty, "market_value": p.market_value}
        for p in positions
    }

    exposure = regime.recommended_gross_exposure

    return {
        "account": account,
        "current_positions": current_positions,
        "target_weights": target_weights,
        "prices": prices,
        "quotes": quotes,
        "exposure": exposure,
        "regime_id": regime.regime_id,
        "run_id": inputs.run_id,
        "inputs": inputs,
        "targets": targets,
        "ranks": {s.ticker: i + 1 for i, s in enumerate(scored)},
        # Kept so the sector preview can re-run construction on the same inputs
        "scored": scored,
        "eligible_tickers": eligible_tickers,
    }, None


@router.get("/sector-preview")
async def sector_preview(db: AsyncSession = Depends(get_db)):
    """What the sector cap would do to the next rebalance. Read-only, places no orders.

    Enabling enforce_sector_cap changes live orders, so this is the check to run
    first. `if_enforced.cash_pct` is the number that decides it: with max_sector_pct
    at 30% a book needs at least 4 distinct sectors to reach fully invested, so a
    thin spread across the candidates parks the remainder in cash. Weights are
    pre-exposure — the rebalancer scales the whole book by the regime's gross
    exposure afterwards.
    """
    from api.data.sectors import load_sector_map, sectors_for_construction
    from api.model.portfolio import (
        UNCLASSIFIED_SECTOR, PortfolioConstraints, construct_portfolio,
    )

    result, error = await _build_rebalance_inputs(db)
    if error:
        return {"error": error}

    tickers = result["eligible_tickers"]
    scored = result["scored"]
    prices = result["prices"]
    equity = result["account"].equity

    resolved = await load_sector_map(db, tickers)
    current = await sectors_for_construction(db, tickers)

    def _summary(sectors: dict[str, str]) -> dict:
        targets = construct_portfolio(scored, equity, prices, sectors)
        by_sector: dict[str, float] = {}
        for t in targets:
            sector = sectors.get(t.ticker) or UNCLASSIFIED_SECTOR
            by_sector[sector] = by_sector.get(sector, 0.0) + t.weight
        invested = sum(t.weight for t in targets)
        return {
            "positions": len(targets),
            "invested_pct": round(invested, 4),
            "cash_pct": round(max(0.0, 1 - invested), 4),
            "sector_weights": {
                s: round(w, 4)
                for s, w in sorted(by_sector.items(), key=lambda kv: -kv[1])
            },
        }

    return {
        "enforce_sector_cap": settings.enforce_sector_cap,
        "max_sector_pct": PortfolioConstraints().max_sector_pct,
        "candidates": len(tickers),
        "resolved_count": len(resolved),
        "distinct_sectors": len(set(resolved.values())),
        "unclassified": sorted(t for t in tickers if t not in resolved),
        "sectors": dict(sorted(resolved.items())),
        # How construction behaves right now, and how it would behave with the
        # cap live. Identical when enforce_sector_cap is already on.
        "as_built_today": _summary(current),
        "if_enforced": _summary(resolved),
    }


@router.post("/rebalance/preview")
async def rebalance_preview(db: AsyncSession = Depends(get_db)):
    """Preview the rebalance plan without executing any orders."""
    result, error = await _build_rebalance_inputs(db)
    if error:
        return {"error": error}

    plan = compute_rebalance(
        current_positions=result["current_positions"],
        target_weights=result["target_weights"],
        prices=result["prices"],
        portfolio_value=result["account"].portfolio_value,
        cash=result["account"].cash,
        exposure_target=result["exposure"],
        ranks=result["ranks"],
        keep_rank=settings.rebalance_keep_rank,
        max_turnover_pct=settings.rebalance_max_turnover_pct,
    )

    return {
        "run_id": result["run_id"],
        "regime_id": result["regime_id"],
        "exposure_target": result["exposure"],
        "portfolio_value": result["account"].portfolio_value,
        "cash": result["account"].cash,
        "is_demo": _broker.is_demo,
        "plan": {
            "sells": [
                {
                    "ticker": o.ticker,
                    "shares": o.shares,
                    "reason": o.reason,
                    "current_pct": o.current_pct,
                    "target_pct": o.target_pct,
                    "delta_pct": o.delta_pct,
                }
                for o in plan.sells
            ],
            "buys": [
                {
                    "ticker": o.ticker,
                    "shares": o.shares,
                    "reason": o.reason,
                    "current_pct": o.current_pct,
                    "target_pct": o.target_pct,
                    "delta_pct": o.delta_pct,
                }
                for o in plan.buys
            ],
            "skipped": plan.skipped,
            "total_sell_value": plan.total_sell_value,
            "total_buy_value": plan.total_buy_value,
            "net_cash_change": plan.net_cash_change,
            "positions_before": plan.positions_before,
            "positions_after": plan.positions_after,
            "total_orders": len(plan.sells) + len(plan.buys),
        },
    }


@router.post("/rebalance/execute")
async def rebalance_execute(db: AsyncSession = Depends(get_db)):
    """Validate a complete portfolio decision before any cancellation or order."""
    return await _execute_rebalance(db)


async def _execute_rebalance(db, *, expected_inputs=None):
    if _rebalance_lock.locked():
        return {"error": "A rebalance is in progress", "skipped_reason": "busy", "orders": []}
    async with _rebalance_lock:
        try:
            return await _execute_one_rebalance(db, expected_inputs=expected_inputs)
        except Exception as exc:
            await db.rollback()
            print(f"[rebalance] Unable to verify paper execution ({type(exc).__name__})")
            return {"error": "Execution unconfirmed. Review the paper account before retrying.",
                    "skipped_reason": "verification_failed", "orders": []}


async def _execute_one_rebalance(db, *, expected_inputs=None):
    # Refuse to trade outside the regular session, before cancelling anything or
    # planning. The scheduler already defers until the open, but it is not the only
    # caller -- this endpoint is also the Rebalance button, and a click at 06:37 ET
    # went straight through. That run paid 329bps of execution against a 1580bps
    # arrival spread, which is what an empty pre-market book costs.
    #
    # last_rebalance_at is deliberately NOT stamped on this path: a skipped
    # rebalance has not rebalanced, and stamping it would make the 20h minimum
    # swallow the next legitimate attempt once the market opens.
    if settings.require_market_hours:
        until_open = await _broker.seconds_until_market_open()
        if until_open is None or until_open > 0:
            reason = ("market clock unavailable" if until_open is None
                      else f"market closed, opens in {until_open / 3600:.1f}h")
            msg = (
                f"No orders submitted — {reason}. Trading outside the regular "
                "session crosses a near-empty book."
            )
            print(f"[rebalance] {msg}")
            return {
                "message": msg,
                "skipped_reason": "market_closed",
                "seconds_until_open": until_open,
                "orders": [],
            }

    def refuse(reason):
        return {"error": reason, "skipped_reason": "unsafe_targets", "orders": []}

    result, error = await _build_rebalance_inputs(db)
    if error:
        return refuse(error)
    inputs = result["inputs"]
    if expected_inputs is not None and inputs != expected_inputs:
        return refuse("Portfolio inputs changed since scheduled preview")
    if not await still_current(db, inputs):
        return refuse("Run or watchlist changed during preflight")

    # Cancel only after validating targets. Reprice the same decision for
    # fills that occurred in flight, never substitute a newer run.
    cancelled = await _broker.cancel_all_orders()
    if cancelled:
        print(f"[rebalance] Cancelled {cancelled} pending orders before replanning")
    result, error = await _price_rebalance(db, inputs)
    if error:
        return refuse(error)
    if not await still_current(db, inputs):
        return refuse("Run or watchlist changed during repricing")

    if _broker.is_demo:
        return refuse("Demo quotes cannot confirm paper executions")
    if await _broker.has_open_orders():
        return refuse("Open orders still unresolved after cancellation")
    sync = await reconcile_trades(db, expected_positions=result["current_positions"])
    if sync.get("still_open") or sync.get("mismatches"):
        return refuse("Unresolved paper fills or inventory mismatch. Review reconciliation.")
    if sync["changed_since_plan"]:
        return refuse("Paper positions changed during reconciliation")
    if not await still_current(db, inputs):
        return refuse("Run or watchlist changed during reconciliation")

    plan = compute_rebalance(
        current_positions=result["current_positions"],
        target_weights=result["target_weights"],
        prices=result["prices"],
        portfolio_value=result["account"].portfolio_value,
        cash=result["account"].cash,
        exposure_target=result["exposure"],
        ranks=result["ranks"],
        keep_rank=settings.rebalance_keep_rank,
        max_turnover_pct=settings.rebalance_max_turnover_pct,
    )

    if not plan.sells and not plan.buys:
        await set_state(db, "last_rebalance_at", datetime.utcnow().isoformat())
        return {"message": "Portfolio already aligned with targets", "orders": []}

    regime = result["regime_id"]
    executed = []
    errors = []

    collar = settings.order_limit_collar_pct
    from api.tracker.execution import confirm_execution, execution_lock, record_order

    spread_skipped: list[dict] = []
    unreliable_quotes: list[dict] = []
    pending = []
    available = amount(result["account"].cash)

    async def _arrival_quote(ticker: str):
        """Quote taken as late as possible before the order goes out. The gap between
        this and the decision quote is delay cost, which is what a plan-time
        benchmark silently folds into 'slippage'."""
        try:
            return (await _broker.get_quotes([ticker])).get(ticker)
        except Exception as e:
            print(f"[rebalance] Arrival quote failed for {ticker} ({type(e).__name__})")
            return None

    # Predicted proceeds size a proposal only. Never use them to fund a buy.
    # Stop on ambiguous outcomes, commit each broker reply separately, and
    # leave the rest of the plan for a fresh run after reconciliation.
    for side, orders in (("sell", plan.sells), ("buy", plan.buys)):
        if errors or pending:
            break
        for order in orders:
            ticker = order.ticker
            try:
                if settings.require_market_hours and not await _broker.is_market_open():
                    raise Unconfirmed("Market closed or clock unavailable")
                if side == "buy":
                    available = min(available, amount((await _broker.get_account()).cash))
                else:
                    held = [p for p in await _broker.get_positions() if p.ticker == ticker]
                    if (len(held) != 1 or held[0].side != "long"
                            or held[0].qty != result["current_positions"][ticker]["shares"]
                            or order.shares > held[0].qty
                            or order.shares > amount(held[0].qty_available)):
                        raise Unconfirmed("Long inventory changed or shares are unavailable")
                arrival = await _arrival_quote(ticker)
                if arrival and not arrival.is_reliable:
                    unreliable_quotes.append({"ticker": ticker, "side": side, "reason": order.reason})
                limit = arrival_limit(arrival, ticker, side, collar)
                if arrival.spread_bps > settings.max_spread_bps and order.reason != "exit":
                    spread_skipped.append({
                        "ticker": ticker, "side": side, "reason": order.reason,
                        "spread_bps": round(arrival.spread_bps, 1), "feed": arrival.feed,
                    })
                    continue
                if side == "buy" and order.shares * amount(limit) > available:
                    raise Unconfirmed("Insufficient confirmed cash at limit price")
                async with execution_lock:
                    # Commit a unique client ID before crossing the process boundary.
                    # Recovery queries that ID and never resends the order.
                    intent = new_intent()
                    rec = record_order(
                        db, order_id=intent, ticker=ticker, side=side,
                        shares=order.shares, reason=order.reason,
                        planning_price=result["prices"].get(ticker), limit_price=limit,
                        decision_quote=result.get("quotes", {}).get(ticker), arrival_quote=arrival,
                    )
                    await db.commit()
                    res = await _broker.submit_order(
                        ticker, order.shares, side, limit_price=limit, client_order_id=intent,
                    )
                    target = next((t for t in result["targets"] if t.ticker == ticker), None)
                    qty = await confirm_execution(
                        db, rec, vars(res), drivers=target.signal_scores if target else {}, regime=regime,
                    )
                    outcome = {
                        "ticker": ticker, "side": side, "shares": qty, "requested_shares": order.shares,
                        "reason": order.reason, "order_id": rec.order_id, "status": rec.status,
                        "filled_price": rec.filled_price,
                    }
                    await db.commit()
                if qty:
                    executed.append(outcome)
                    value = qty * amount(outcome["filled_price"])
                    available += value if side == "sell" else -value
                if outcome["status"] not in TERMINAL:
                    pending.append(outcome)
                    break
                if qty != order.shares:
                    errors.append({**outcome, "error": "Order ended without a complete fill"})
                    break
            except Exception as exc:
                await db.rollback()
                message = (str(exc) if isinstance(exc, Unconfirmed)
                           else "Order outcome unknown. Check paper fills before retrying.")
                errors.append({"ticker": ticker, "side": side, "error": message})
                break

    if executed and not pending and not errors:
        await set_state(db, "last_rebalance_at", datetime.utcnow().isoformat())

    sell_count = sum(1 for o in executed if o["side"] == "sell")
    buy_count = sum(1 for o in executed if o["side"] == "buy")
    msg = f"Confirmed fills: {sell_count} sells, {buy_count} buys"
    if plan.skipped:
        msg += f", {len(plan.skipped)} within tolerance"
    if spread_skipped:
        msg += f", {len(spread_skipped)} on a spread over {settings.max_spread_bps:.0f}bps"
    if unreliable_quotes:
        msg += f", {len(unreliable_quotes)} unreliable quotes (not traded)"
    if errors:
        msg += f", {len(errors)} errors"
    if pending:
        msg += f", {len(pending)} awaiting reconciliation"

    return {
        "message": msg,
        "is_demo": _broker.is_demo,
        "orders": executed,
        "pending": pending,
        **({"error": msg, "skipped_reason": "incomplete_execution"} if pending or errors else {}),
        "errors": errors,
        "skipped": plan.skipped,
        # Names the spread ceiling kept us out of. Surfaced rather than dropped:
        # a name skipped every cycle is a name the model wants but cannot be traded
        # economically, which is worth knowing.
        "spread_skipped": spread_skipped,
        # Unusable prices now stop the plan before submission.
        "unreliable_quotes": unreliable_quotes,
    }
