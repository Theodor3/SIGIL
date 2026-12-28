"""Offline attribution for the archived commodity experiment.

Usage: python -m research.paper_league.commodity_build PANEL WORK PROXIES
PROXIES contains the two pinned, private Yahoo chart captures. No downloads,
credentials, simulated orders or operational API imports.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

import numpy as np

from research.paper_league import commodity
from research.relationships_next import extension54, open54

SHA = {"USO": "74ecf9da35232932c5243141ce1bc9d2ff4b1d2735df7aa9574fad3a415d555d",
       "UNG": "4504a4727cd9f6731746a3145323235ca8a4884d35ab0becd475705f174ea730"}


def proxy_panel(folder):
    prices = {}
    for ticker, digest in SHA.items():
        payload = (folder / (ticker + ".json")).read_bytes()
        if hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError(f"{ticker} capture changed")
        chart = json.loads(payload)["chart"]
        row, = chart["result"]
        fields = {"symbol": ticker, "currency": "USD", "dataGranularity": "1d",
                  "exchangeTimezoneName": "America/New_York", "instrumentType": "ETF"}
        if chart["error"] or any(row["meta"].get(k) != v for k, v in fields.items()):
            raise ValueError(f"{ticker} metadata mismatch")
        stamps = [datetime.fromtimestamp(x, timezone.utc).date().isoformat() for x in row["timestamp"]]
        values = np.asarray(row["indicators"]["adjclose"][0]["adjclose"], dtype=float)
        if (stamps != sorted(set(stamps)) or len(stamps) != 1255 or values.shape != (1255,)
                or not np.isfinite(values).all() or (values <= 0).any()):
            raise ValueError(f"{ticker} malformed archive")
        prices[ticker] = dict(zip(stamps, values.tolist()))
    if prices["USO"].keys() != prices["UNG"].keys():
        raise ValueError("ETF calendars disagree")
    return prices


def evaluate(panel, work, folder):
    """Attribute gross marginal effects at a common opening price and clock."""
    days, names, opens = open54.load(panel, work)
    late, stocks, spy, _ = extension54.assemble(panel, work / "equities" / "raw")
    closes = np.cumprod(1 + np.column_stack((stocks, spy)) / 100, axis=0)
    if days[-len(late):] != late or closes.shape != opens.shape:
        raise ValueError("Historical dates or shapes disagree")
    prices = proxy_panel(folder)
    energy = [names.index(n) for n in commodity.EXPOSURE]
    first = days.index("2023-05-19") - 1
    step = commodity.SHOCK
    rows = []
    for i in range(first, len(days) - step - 1, step):
        start = i + 1 - commodity.WINDOW
        window = days[start:i+1]
        ctx = {"proxies": {t: np.array([q[d] for d in window]) for t, q in prices.items()}}
        result = commodity.diagnose(window, names, closes[start:i+1], ctx)
        if "reason" in result:
            raise ValueError(f"Unexpected missing inputs on {days[i]}: {result['reason']}")
        s = np.array([result["scores"].get(t, 0.) for t in commodity.EXPOSURE])
        forward = 10000 * (opens[i+1+step, :-1] / opens[i+1, :-1] - 1)
        basket = forward[energy]
        # Same intercept as the league: marginal weight is 0.5*(s_i-mean(s))/36.
        # Split the gross edge into a sector tilt and selection within the sector.
        within = .5 / 36 * (s @ (basket - basket.mean()))
        sector = .5 / 36 * s.sum() * (basket.mean() - forward.mean())
        gross = .5 / 36 * (s @ (basket - forward.mean()))
        if not np.isclose(gross, within + sector, atol=1e-9):
            raise ValueError("Attribution failed")
        rows.append([bool(result["scores"]), abs(result["z"]["USO"]) >= 1,
                     abs(result["z"]["UNG"]) >= 1, any(r["qualified"] for r in result["stocks"].values()),
                     np.count_nonzero(s > 0), np.count_nonzero(s < 0), gross, within, sector])
    series = np.array(rows)
    active = series[series[:, 0] > 0]
    columns = ("active", "oilShock", "gasShock", "eligible", "positiveNames", "negativeNames")
    return dict(intervals=len(rows), **dict(zip(columns, series[:, :6].sum(axis=0).astype(int).tolist())),
                activeWins=int(np.sum(active[:, 6] > 0)),
                activeMeanGrossBp=float(active[:, 6].mean()) if len(active) else None,
                meanGrossBp=float(series[:, 6].mean()), meanSelectionBp=float(series[:, 7].mean()),
                meanSectorBp=float(series[:, 8].mean()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for item in ("panel", "work", "proxies"):
        parser.add_argument(item, type=Path)
    args = parser.parse_args()
    print(json.dumps(evaluate(args.panel, args.work, args.proxies), allow_nan=False, indent=2))
