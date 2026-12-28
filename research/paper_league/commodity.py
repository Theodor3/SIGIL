"""Paper-only commodity repricing test. No data access or trading operations.

The caller supplies a common prefix through the signal close and must align
the two proxy series to the same sessions as the stocks. Indexing must end
before the simulated entry. See commodity.md for the research specification.
"""
from datetime import date
from math import sqrt

import numpy as np

VERSION = "commodity-repricing-v1"
PROXIES = ("USO", "UNG")
# Direct production, except for SLB's indirect link via client spending.
EXPOSURE = {"COP": 1., "CVX": 1., "OXY": 1., "SLB": .5, "XOM": 1.}
FIRST_DECISION = "2023-04-03"  # FY22 disclosures precede this exercise
WINDOW = 127
SHOCK = 5
RIDGE = 0.10


def _fit(values):
    """Two oil/gas sensitivities per stock after removing intercept and SPY."""
    design = np.column_stack((np.ones(len(values)), values[:, 0]))
    if np.std(values[:, 0]) < 1e-8:
        raise ValueError("Insufficient SPY variation")
    market = np.linalg.lstsq(design, values[:, 1:], rcond=None)[0]
    residuals = values[:, 1:] - design @ market
    sigma = residuals.std(axis=0, ddof=1)
    if np.any(sigma[:2] < 1e-8):
        raise ValueError("Insufficient independent proxy variation")
    x = residuals[:, :2] / sigma[:2]
    cross = x.T @ x / (len(x) - 1)
    if abs(cross[0, 1]) >= .98:
        raise ValueError("Cannot separate oil from gas")
    # Standardizing both factors gives them the same ridge penalty.
    beta = np.linalg.solve(cross + RIDGE * np.eye(2),
                           x.T @ residuals[:, 2:] / (len(x) - 1)) / sigma[:2, None]
    return market, sigma, beta


def _evidence(tickers, prices):
    returns = np.diff(np.log(prices), axis=0)
    train, recent = returns[:-SHOCK], returns[-SHOCK:]
    market, sigma, beta = _fit(train)
    # A positive economic link needs the same sign in both nonoverlapping
    # subwindows. Never amplify a weak relationship to match a stronger one.
    halves = [_fit(section)[2] for section in np.array_split(train, 2)]
    stable = np.maximum(0., np.minimum.reduce([beta, *halves]))
    shock = (recent[:, 1:] - np.column_stack((np.ones(SHOCK), recent[:, 0])) @ market).sum(axis=0)
    scale = sqrt(SHOCK) * sigma
    z = shock[:2] / scale[:2]
    implied = (np.clip(z, -3., 3.) * scale[:2]) @ stable
    rows, scores = {}, {}
    for i, ticker in enumerate(tickers):
        actual = float(shock[2+i])
        expected = float(implied[i])
        # Both factors can offset each other. At least one sufficiently
        # large innovation needs a stable loading for this particular name.
        eligible = bool(np.any((abs(z) >= 1.) & (stable[:, i] > 1e-8)))
        sign = float(np.sign(expected))
        remaining = max(0., abs(expected) - max(0., sign * actual))
        risk = scale[2+i]
        score = (EXPOSURE[ticker] * sign * min(remaining / risk, 1.)
                 if eligible and risk > 1e-8 else 0.)
        if abs(score) > 1e-8:
            scores[ticker] = float(score)
        rows[ticker] = {"beta": dict(zip(PROXIES, stable[:, i].tolist())),
                        "impliedLogPct": 100 * expected, "observedLogPct": 100 * actual,
                        "qualified": eligible, "score": scores.get(ticker, 0.)}
    return {"z": dict(zip(PROXIES, z.tolist())), "stocks": rows, "scores": scores}


def diagnose(dates, names, closes, context):
    """Return auditable per-name calculations or an explicit coverage failure."""
    def skip(reason):
        return {"scores": {}, "reason": reason}

    if len(dates) < WINDOW:
        return skip("Need 127 aligned closes.")
    if len(set(names)) != len(names) or "SPY" in names:
        raise ValueError("Expected unique stocks, SPY is supplied separately")
    recent = [date.fromisoformat(d) for d in dates[-WINDOW:]]
    if [d.isoformat() for d in recent] != list(dates[-WINDOW:]) or any(
            d.weekday() >= 5 for d in recent) or any(
            not 1 <= (b - a).days <= 4 for a, b in zip(recent, recent[1:])):
        raise ValueError("Invalid market session sequence")
    if dates[-1] < FIRST_DECISION:
        return skip("Outside the dated exposure map.")
    tickers = [t for t in EXPOSURE if t in names]
    if not tickers:
        return skip("No covered oil or gas businesses.")
    proxies = context.get("proxies", {})
    if not isinstance(proxies, dict) or not all(key in proxies for key in PROXIES):
        return skip("Missing oil or gas proxy.")
    if np.shape(closes) != (len(dates), len(names)+1) or any(
            np.shape(proxies[key]) != (len(dates),) for key in PROXIES):
        raise ValueError("Commodity inputs must use the same cutoff")
    if any(np.ma.isMaskedArray(x) or np.asarray(x).dtype.kind not in "fiu"
           for x in [closes, *(proxies[k] for k in PROXIES)]):
        return skip("Invalid stock or proxy input type.")
    prices = np.column_stack((closes[-WINDOW:, -1],
                              *(proxies[k][-WINDOW:] for k in PROXIES),
                              closes[-WINDOW:, [names.index(t) for t in tickers]]))
    if not np.isfinite(prices).all() or (prices <= 0).any():
        return skip("Incomplete stock, market or commodity prices.")
    if np.any((prices[-4:] == prices[-1]).all(axis=0)):
        return skip("Four unchanged closing marks. Prices may be stale.")
    try:
        return _evidence(tickers, prices.astype(float))
    except (ValueError, np.linalg.LinAlgError) as exc:
        return skip(str(exc) + ".")


def signal(dates, names, closes, context):
    """Signed research tilts, no allocation units. Unscored names stay neutral."""
    return diagnose(dates, names, closes, context)["scores"]


def explain(dates, names, closes, context):
    detail = diagnose(dates, names, closes, context)
    if "reason" in detail:
        return "No tilt. " + detail["reason"]
    z, scores = detail["z"], detail["scores"]
    note = f"5-day shocks vs SPY · USO {z['USO']:+.2f}σ · UNG {z['UNG']:+.2f}σ. "
    if not scores:
        if max(map(abs, z.values())) < 1:
            return note + "Both below the 1σ trigger."
        if not any(row["qualified"] for row in detail["stocks"].values()):
            return note + "No stable positive exposure to the shock."
        return note + "No pricing gap left under the model."
    name = max(scores, key=lambda t: abs(scores[t]))
    row = detail["stocks"][name]
    return (note + f"{name} · implied {row['impliedLogPct']:+.2f}% vs "
            f"observed {row['observedLogPct']:+.2f}% (log, market-adjusted).")
