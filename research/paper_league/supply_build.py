"""Offline mechanism checks on an aligned IEX panel. Only returns aggregates."""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path

import numpy as np

from . import strategies, supply


def _summary(path, draws):
    means = np.mean(path[draws], axis=1)
    return [round(float(x), 3) for x in (path.mean(), *np.quantile(means, [.025, .975]))]


def evaluate(bars):
    """The caller supplies the private, adjusted open and close archive."""
    names = json.loads((Path(__file__).resolve().parents[2]/"api/paper_round.json")
                       .read_bytes())["names"]
    if names[-1] != "SPY" or not set(names) <= bars.keys():
        raise ValueError("Incomplete price panel")
    dates = sorted(bars["SPY"])
    start, last = dates.index("2023-05-19"), dates.index("2026-12-21")
    if last-start != 900 or start < supply.HISTORY:
        raise ValueError("Expected 180 complete intervals and a warmup")
    days = dates[start-supply.HISTORY:last+1]
    if any(set(d for d in bars[s] if days[0] <= d <= days[-1]) != set(days) for s in names):
        raise ValueError("Date gap across the shared panel")
    prices = np.array([[bars[s][day] for s in names] for day in days])
    if (prices.shape != (len(days), 37, 2) or prices.dtype.kind not in "iuf"
            or not np.isfinite(prices).all() or np.any(prices <= 0)):
        raise ValueError("Invalid opening or closing marks")
    stocks = names[:-1]
    sector = strategies._roster()
    peers = {key: [i for i, s in enumerate(stocks) if sector[s] == sector[key] and s != key]
             for key in stocks}
    rng = np.random.default_rng(5561)
    blocks = rng.integers(0, 180, (5000, 45, 1))
    draws = ((blocks+np.arange(4)) % 180).reshape(5000, 180)
    reverse = tuple((stamp, buyer, supplier) for stamp, supplier, buyer in supply.LINKS)
    scenarios = {"primary": (supply.LINKS, 2.), "reverse": (reverse, 2.),
                 "lower": (supply.LINKS, 1.5), "upper": (supply.LINKS, 2.5)}
    summary, paths = {}, {}
    for key, (links, threshold) in scenarios.items():
        diagnostics, shock_count, tickers = [], Counter(), Counter()
        active = 0
        for j in range(supply.HISTORY, len(days)-5, 5):
            prior = slice(j-supply.HISTORY, j)
            scores, shocks, _ = supply._evaluate(
                days[prior], stocks, prices[prior, :, 1], links, threshold)
            # The first price accessed for outcomes is after the last decision close.
            moves = 10000*(prices[j+5, :-1, 0]/prices[j, :-1, 0]-1)
            values = [score*(moves[stocks.index(s)] - moves[peers[s]].mean())
                      for s, score in scores.items() if score]
            diagnostics.append(float(np.mean(values)) if values else 0.)
            active += bool(values)
            shock_count.update(h.supplier for h in shocks)
            tickers.update(s for s, score in scores.items() if score)
        path = paths[key] = np.array(diagnostics)
        summary[key] = dict(windows=len(path), active=active, buyers=len(tickers),
                            linksFlagged=sum(shock_count.values()),
                            mostUpstream=shock_count.most_common(1),
                            scoreBp=_summary(path, draws))
    summary["primaryMinusReverseBp"] = _summary(paths["primary"]-paths["reverse"], draws)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archives", type=Path, nargs="+")
    panel = {}
    for file in parser.parse_args().archives:
        group = json.loads(file.read_bytes())
        if panel.keys() & group.keys():
            raise ValueError("Overlapping symbols")
        panel.update(group)
    print(json.dumps(evaluate(panel), indent=2))

