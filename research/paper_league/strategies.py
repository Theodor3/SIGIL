"""Fixed long-only paper proposals from a history ending at the decision close.

The caller provides complete, calendar-aligned adjusted closes, with SPY last.
It owns timing (21-session refresh, SPY buy and hold), execution and accounting.
These are offline research weights. A stale-price guard cannot prove availability.
"""
from datetime import date
from hashlib import sha256
import json
from math import fsum
from pathlib import Path

import numpy as np


GROUPING = Path(__file__).resolve().parents[1] / "overnight" / "grouping.json"
ROSTER_HASH = "6f21e973d45feb5502e1725ee2bc4b404a86284ae6d50b9648e46fd3f18ae948"
MIN_HISTORY = 127
REFRESH = 21


def _roster():
    entries = json.loads(GROUPING.read_bytes())["top_ideas"]
    pairs = sorted((r["ticker"], r["sector"]) for r in entries)
    encoded = json.dumps(pairs, separators=(",", ":")).encode("utf-8")
    if sha256(encoded).hexdigest() != ROSTER_HASH:
        raise ValueError("Expected the fixed 36-stock sector mapping")
    return dict(pairs)


def _validate(dates, names, closes, sectors):
    if len(dates) < MIN_HISTORY:
        raise ValueError("Need at least 127 closes through the decision date")
    if len(names) != 36 or not all(isinstance(s, str) for s in names) or set(names) != set(sectors):
        raise ValueError("Names must contain the original 36 unique equities without SPY")
    if (not isinstance(closes, np.ndarray) or np.ma.isMaskedArray(closes)
            or closes.shape != (len(dates), 37) or closes.dtype.kind not in "iuf"):
        raise ValueError("Expected numeric adjusted closes with one row per date and SPY last")
    previous = None
    for stamp in dates:
        if not isinstance(stamp, str):
            raise ValueError("Need ISO session dates")
        day = date.fromisoformat(stamp)
        if stamp != day.isoformat() or day.weekday() >= 5:
            raise ValueError("Expected YYYY-MM-DD trading weekdays")
        if previous is not None and not 1 <= (day - previous).days <= 4:
            raise ValueError("Duplicate, out-of-order or stale calendar")
        previous = day
    prices = np.asarray(closes, dtype=np.float64)
    if not np.isfinite(prices).all() or (prices <= 0).any():
        raise ValueError("All adjusted closes must be finite and positive")
    # Avoid treating a repeated last quote as evidence of low risk. Genuine
    # unchanged closes can also trip this conservative research guard.
    if (prices[-4:] == prices[-1]).all(axis=0).any():
        raise ValueError("Potentially stale price at decision date")
    return prices[:, :-1]


def _equal(symbols):
    return {name: 1.0 / len(symbols) for name in symbols}


def propose(dates: list[str], names: list[str],
            closes: np.ndarray) -> dict[str, dict[str, float]]:
    """Return five normalized, positive-weight proposals using only supplied rows.

    Equity i uses closes[:, i]. Momentum uses close[t-21] / close[t-126] - 1.
    Ties break by ascending ticker. Risk keeps the same six, inverse-weighted
    by sample volatility over 63 daily simple returns through t. Sector gives
    one equal-weight slot to each group's highest-momentum member.
    """
    sectors = _roster()
    px = _validate(dates, names, closes, sectors)
    with np.errstate(over="ignore", invalid="ignore", divide="ignore"):
        momentum = px[-22] / px[-127] - 1.0
        daily = px[-63:] / px[-64:-1] - 1.0
        volatility = daily.std(axis=0, ddof=1)
    if (not np.isfinite(momentum).all() or (momentum <= -1).any()
            or not np.isfinite(volatility).all() or (volatility <= 0).any()
            or (daily <= -1).any()):
        raise ValueError("Invalid momentum or trailing volatility")
    order = sorted(range(36), key=lambda i: (-momentum[i], names[i]))
    best = order[:6]
    picks = [names[i] for i in best]
    leaders = {}
    for i in order:
        leaders.setdefault(sectors[names[i]], names[i])

    # A shared numerator prevents overflow when a volatility is very small.
    inverse = volatility[best].min() / volatility[best]
    total = fsum(inverse)
    risk = {ticker: float(weight / total) for ticker, weight in zip(picks, inverse, strict=True)}
    if min(risk.values()) <= 0:
        raise ValueError("Inverse volatility weights cannot be represented")
    return {
        "momentum": _equal(picks),
        "risk": risk,
        "sector": _equal(list(leaders.values())),
        "equal": _equal(sorted(names)),
        "spy": {"SPY": 1.0},
    }
