"""Study-risk challenger v1. Paper proposals only, with no execution dependencies.

Study 52 found better evidence for absolute magnitude than direction. Use
its fixed EWMA as one candidate, and score only *realized* one-step forecasts
before deciding today's blend. Study 51's contemporaneous dependence informs
risk allocation. Our 50% shrinkage, risk parity and 2x equal cap are new test
assumptions. The resulting daily magnitude proxy has percent units, not a
calibrated standard deviation, return prediction or 21-day guarantee.

Studies 53/54 are context only. Neither residual correlation nor peer shocks
change exposure. The prior peer timing exercise failed its promotion gate.
The caller is responsible for complete, adjusted, available-as-of closes and
for delaying any synthetic fill until the following open.
"""
from math import fsum

import numpy as np

from research.paper_league import strategies
from research.relationships_next import links, moves

WINDOW = 63
VERSION = "study-risk-v1"


def _forecasts(magnitudes):
    """Produce 63 predictions before their targets plus one unscored forecast."""
    # The extra final row is an empty slot. The Study 52 routine reads only
    # preceding magnitudes, including the last available close for tomorrow.
    padded = np.vstack([magnitudes, np.zeros_like(magnitudes[0])])
    ewma = moves.exponential_mean(padded)[WINDOW:]
    mean = np.lib.stride_tricks.sliding_window_view(magnitudes, WINDOW, axis=0).mean(axis=2)
    return ewma, mean


def _blend(magnitudes):
    ewma, mean = _forecasts(magnitudes)
    scale = mean[0]  # one scale per stock, frozen before the 63 scores
    if np.any(scale <= 0):
        raise ValueError("Missing first-window movement")

    def loss(forecast):
        errors = (forecast[:-1] - magnitudes[WINDOW:]) / scale
        return float(np.mean(errors ** 2))

    fast, slow = loss(ewma), loss(mean)
    total = fast + slow
    if not np.isfinite(total):
        raise ValueError("Invalid magnitude loss")
    share = slow / total if total else 0.5
    skill = 100 * (1 - fast / slow) if slow else None
    prediction = share * ewma[-1] + (1 - share) * mean[-1]
    if not np.isfinite(prediction).all() or np.any(prediction <= 0):
        raise ValueError("Invalid move estimate")
    stats = dict(sessions=WINDOW, ewmaShare=share, ewmaLoss=fast,
                 baselineLoss=slow, skillPct=skill)
    return prediction, ewma[-1], mean[-1], stats


def _parity(correlation, move):
    """Equalize modeled contributions, then cap and redistribute pro rata.

    Set x = unnormalized portfolio weights times forecast moves. Each coordinate
    solves x_i^2 + (sum over j != i of R_ij x_j) x_i = 1. With half shrinkage,
    R is positive definite even if two price histories are perfectly correlated.
    """
    n = len(move)
    shrunk = (correlation + np.eye(n)) / 2
    x = np.ones(n)
    for _ in range(200):
        for j in range(n):
            cross = shrunk[j] @ x - x[j]
            x[j] = 2 / (np.hypot(cross, 2) + cross)
        if np.max(np.abs(x * (shrunk @ x) - 1)) < 1e-10:
            break
    else:
        raise ValueError("Risk budgets did not converge")

    raw = x / move
    cap = 2 / n
    weights = np.zeros(n)
    free = np.ones(n, dtype=bool)
    while free.any():
        remaining = 1 - fsum(weights[~free])
        weights[free] = remaining * raw[free] / fsum(raw[free])
        over = free & (weights > cap)
        if not over.any():
            break
        weights[over] = cap
        free[over] = False
    if not np.all(weights > 0) or abs(fsum(weights) - 1) > 1e-12:
        raise ValueError("Invalid residual budget")
    proxy = shrunk * np.outer(move, move)
    contributions = weights * (proxy @ weights)
    weighted = float(np.sqrt(contributions.sum()))
    equal = float(np.sqrt(proxy.mean()))
    return weights, 100 * contributions / contributions.sum(), equal, weighted


def _oil(returns, names):
    pair = returns[:, [names.index("XOM"), names.index("CVX")]]
    basket = returns[:, [names.index(s) for s in ("COP", "OXY", "SLB")]].mean(axis=1)
    controls = [returns[:, -1], basket]
    # Respect Study 53's training / evaluation separation. A degenerate
    # regression must not produce an apparent correlation from roundoff.
    design = np.column_stack([np.ones(len(pair)), *controls])
    if np.linalg.matrix_rank(design[:WINDOW]) < 3:
        return None
    residual = links.residuals(pair, controls, WINDOW)
    if np.any(residual.std(axis=0) <= 1e-10 * pair[WINDOW:].std(axis=0)):
        return None
    return links.correlation(residual)


def propose(dates: list[str], names: list[str], closes: np.ndarray) -> dict:
    """Use exactly the trailing 127 closes of the 36-stock roster with SPY last.

    Every target weight is a fraction of total equity. All suffix-Pct fields
    use percentage points. A negative post-cap risk contribution denotes a
    diversifier. Scores are pooled mean squared errors in normalized units.
    """
    sectors = strategies._roster()
    strategies._validate(dates, names, closes, sectors)
    ordered = sorted(names)
    columns = [names.index(n) for n in ordered] + [len(names)]
    prices = closes[-(2*WINDOW+1):, columns].astype(float)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        try:
            returns = 100 * (prices[1:] / prices[:-1] - 1)
            stocks = returns[:, :-1]
            recent = stocks[WINDOW:]
            if np.any(returns <= -100) or np.any(recent.std(axis=0) <= 1e-12):
                raise ValueError("Invalid returns or constant recent series")
            move, ewma, baseline, forecast = _blend(np.abs(stocks))
            corr = np.corrcoef(recent.T)
            weights, contributions, equal, weighted = _parity(corr, move)
            # Study 54 diagnostic. Exclude the current date from the percentile,
            # and each stock from its own peer set. Never use this in sizing.
            peers = moves.others(moves.normalize(stocks, WINDOW))
            shock = peers[-1] >= np.quantile(peers[:-1], .9, axis=0)
            residual = _oil(returns, ordered)
        except (FloatingPointError, np.linalg.LinAlgError) as exc:
            raise ValueError("Unusable price panel for study risk") from exc

    inverse = 1 / move
    inverse /= inverse.sum()
    rows = []
    for i, ticker in enumerate(ordered):
        if weights[i] >= 2/len(ordered) - 1e-12:
            reason = "Capped at twice equal weight."
        elif abs(weights[i] - inverse[i]) < .00005:
            reason = "Near the inverse move-size weight."
        elif weights[i] < inverse[i]:
            reason = "Risk balancing trimmed the inverse move-size weight."
        else:
            reason = "Risk balancing raised the inverse move-size weight."
        rows.append(dict(ticker=ticker, sector=sectors[ticker], weight=float(weights[i]),
                         movePct=float(move[i]), baselinePct=float(baseline[i]),
                         ewmaPct=float(ewma[i]), peerShock=bool(shock[i]),
                         riskSharePct=float(contributions[i]), reason=reason))
    risk = dict(equalRiskPct=equal, weightedRiskPct=weighted,
                maxWeightPct=float(100 * weights.max()), peerShockCount=int(shock.sum()),
                oilCorrelation=float(corr[ordered.index("XOM"), ordered.index("CVX")]),
                oilResidualCorrelation=residual)
    return dict(version=VERSION, asof=dates[-1], studies=[51, 52, 53, 54],
                weights={row["ticker"]: row["weight"] for row in rows},
                forecast=forecast, risk=risk, decisions=rows)
