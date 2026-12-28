"""Paper-only supplier spillover experiment. No network, order or broker imports.

The issuer sources and fixed protocol are in supply.md. An upstream stock's
unusual return is a noisy market proxy, never a verified physical disruption.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from math import fsum
from typing import NamedTuple

import numpy as np

from . import strategies

VERSION = "supplier-shocks-v1"
SESSIONS = 5
HISTORY = 127
THRESHOLD = 2.
HALF_LIFE = 3.

# Disclosure day, supplier proxy, downstream user or distributor. The shock
# itself must be strictly after this date, not just the eventual decision.
LINKS = (
    ("2019-07-23", "SLB", "CVX"),
    ("2020-01-27", "GE", "BA"),
    ("2020-07-21", "DE", "HD"),
    ("2021-09-15", "MSFT", "WFC"),
    ("2021-11-30", "AMZN", "GS"),
    ("2021-12-02", "AMZN", "PFE"),
    ("2022-02-16", "AMD", "AMZN"),
    ("2022-04-06", "AMZN", "BA"),
    ("2022-04-06", "MSFT", "BA"),
    ("2022-09-20", "NVDA", "AMZN"),
    ("2022-09-20", "NVDA", "MSFT"),
    ("2022-09-20", "NVDA", "ORCL"),
    ("2022-11-10", "AMD", "MSFT"),
    ("2022-11-10", "AMD", "ORCL"),
    ("2023-05-23", "AVGO", "AAPL"),
    ("2023-08-02", "INTC", "AMZN"),
    ("2023-11-29", "AMZN", "MRK"),
    ("2024-04-09", "RTX", "BA"),
    ("2026-12-15", "SLB", "XOM"),
)


class Shock(NamedTuple):
    supplier: str
    buyer: str
    date: str
    z: float
    score: float


def _surprises(supplier, market, peers, buyer):
    """Five out-of-fit standardized errors with prediction leverage correction."""
    x = np.column_stack((np.ones(len(supplier)), market, peers, buyer))
    train, recent = x[:-SESSIONS], x[-SESSIONS:]
    y = supplier[:-SESSIONS]
    # Single SVD for the least-squares fit and the variance of each new forecast.
    u, s, vt = np.linalg.svd(train, full_matrices=False)
    if s[-1] <= 1e-10*s[0]:
        return None
    beta = vt.T @ ((u.T @ y)/s)
    errors = y - train @ beta
    variance = (errors @ errors)/(len(y)-len(s))
    if variance <= 1e-16:
        return None
    leverage = ((recent @ vt.T/s)**2).sum(axis=1)
    z = (supplier[-SESSIONS:] - recent @ beta)/np.sqrt(variance*(1+leverage))
    if not np.isfinite(z).all():
        raise ValueError("Invalid supplier residual")
    return z


def _evaluate(dates, names, closes, links=LINKS, threshold=THRESHOLD):
    """Also used by the prespecified reverse-direction and cutoff diagnostics."""
    if len(dates) != len(closes):
        raise ValueError("Price and date lengths differ")
    dates, closes = dates[-HISTORY:], closes[-HISTORY:]
    sectors = strategies._roster()
    strategies._validate(dates, names, closes, sectors)
    px = np.asarray(closes, dtype=float)
    with np.errstate(over="ignore", invalid="ignore"):
        returns = px[1:]/px[:-1] - 1
    if not np.isfinite(returns).all() or (returns <= -1).any():
        raise ValueError("Invalid supplier returns")
    columns = dict(zip(names, returns.T[:-1], strict=True))
    groups = {s: sorted(n for n in names if sectors[n] == s) for s in set(sectors.values())}
    eligible = Counter()
    hits = []
    for disclosed, source, target in links:
        if disclosed >= dates[-1]:
            continue
        eligible[target] += 1
        # No part of source or target is recycled through the peer control.
        peers = [columns[n] for n in groups[sectors[source]] if n not in (source, target)]
        z = _surprises(columns[source], returns[:, -1], np.mean(peers, axis=0), columns[target])
        if z is None:
            continue  # No reliable estimate. Keep this edge at zero in the denominator.
        for age in range(SESSIONS):
            day, surprise = dates[-1-age], float(z[-1-age])
            if day <= disclosed:
                break
            if abs(surprise) >= threshold:
                strength = max(-1., min(1., surprise/3.)) * 2**(-age/HALF_LIFE)
                hits.append(Shock(source, target, day, surprise, strength))
                break  # A cluster on one edge contributes at most once.
    grouped = defaultdict(list)
    for hit in hits:
        grouped[hit.buyer].append(hit.score)
    scores = {buyer: fsum(values)/eligible[buyer] for buyer, values in grouped.items()}
    return scores, hits, eligible


def signal(dates, names, closes, context):
    """Scores tilt buyers in the direction of their suppliers' unusual moves."""
    return _evaluate(dates, names, closes)[0]


def explain(dates, names, closes, context):
    """Decision evidence for the league. The largest contribution includes dilution."""
    scores, hits, eligible = _evaluate(dates, names, closes)
    if not hits:
        return f"No qualifying supplier price shock across {sum(eligible.values())} dated links in five sessions."
    hit = max(hits, key=lambda h: abs(h.score)/eligible[h.buyer])
    return (f"{len(hits)}/{sum(eligible.values())} links flagged. {hit.date} {hit.supplier} "
            f"{hit.z:+.2f}σ after market, peers and buyer. {hit.buyer} net score "
            f"{scores[hit.buyer]:+.2f}. Price proxy only, no disruption confirmed.")

