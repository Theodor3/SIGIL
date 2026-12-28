"""Offline Study 53 (XOM/CVX) and 55 (industry flow proxies).

Run links.py PANEL to write summary JSON, or append --check to verify it.
The two studies reuse Study 51's dates. The lag and pair were already explored.
These are descriptive diagnostics with static, hindsight-selected membership.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
BEA = ROOT / "api/research/data/bea_use_summary.csv"
SUMMARY = ROOT / "web/src/components/Spillovers/links.json"
PANEL_HASH = "f8be6b46debe795a44d169bab4a84deb66a546e8837b36f07ca928e7151a4705"
BEA_HASH = "c6ed553df14dd3b5345160a4bc3ec047f010487d66ea0273cf95cf2a4a3f9f19"
CUT = 1610
BINS, LIMIT = 30, 4
SHUFFLES = 199
COVERAGE = 0.40

# Frozen, deliberately coarse proxies. Nothing here establishes a firm contract.
# BEA Use rows are commodities. Columns are buying industries. The CSV omits
# reference year and release date. We never infer date-of-availability from it.
# Broad economic families are exclusion guards. Health includes UNH and the
# pharma proxies for 325. Consumer combines autos, apparel and retail.
GROUPS = {
    "211": ("Oil and gas", "energy", ["COP", "OXY"]),
    "213": ("Mining support", "energy", ["SLB"]),
    "333": ("Machinery", "industrial", ["CAT", "DE"]),
    "334": ("Computers and electronics", "tech", ["AAPL", "AMD", "AVGO", "INTC", "NVDA"]),
    "3361MV": ("Motor vehicles", "consumer", ["TSLA"]),
    "3364OT": ("Other transport equipment", "industrial", ["BA", "RTX"]),
    "315AL": ("Apparel", "consumer", ["NKE"]),
    "325": ("Chemicals", "health", ["ABBV", "JNJ", "LLY", "MRK", "PFE"]),
    "452": ("General merchandise", "consumer", ["COST", "WMT"]),
    "4A0": ("Other retail", "consumer", ["HD"]),
    "511": ("Publishing and software", "tech", ["CRM", "MSFT", "ORCL"]),
    "521CI": ("Credit intermediation", "finance", ["BAC", "JPM", "WFC"]),
    "523": ("Securities", "finance", ["GS"]),
    "524": ("Insurance", "health", ["UNH"]),
}
# Omit integrated oil, payments and multi-industry exposures from the network.
OMIT = ["AMZN", "CVX", "GE", "MA", "V", "XOM"]


def load_returns(path):
    raw = Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PANEL_HASH:
        raise ValueError("Expected the frozen 39-symbol Study 51 panel")
    rows = json.loads(raw)["rows"]
    symbols = [s for s in rows[0] if s not in ("date", "CORN", "DBA")]
    expected = [s for _, _, group in GROUPS.values() for s in group] + OMIT + ["SPY"]
    if sorted(symbols) != sorted(expected) or len(rows) != 2301:
        raise ValueError("Ticker mapping or observation count mismatch")
    prices = np.array([[r[s] for s in symbols] for r in rows], dtype=float)
    if not np.isfinite(prices).all() or np.any(prices <= 0):
        raise ValueError("Nonpositive or nonfinite prices")
    returns = 100 * (prices[1:] / prices[:-1] - 1)
    return dict(zip(symbols, returns.T))


def residuals(series, controls, cut):
    """Estimate intercept and exposures on training rows only, apply to later rows."""
    x = np.column_stack([np.ones(len(series)), *controls])
    beta = np.linalg.lstsq(x[:cut], series[:cut], rcond=None)[0]
    return series[cut:] - x[cut:] @ beta


def correlation(points):
    return float(np.corrcoef(points.T)[0, 1])


def panel(points, adjustment, lag):
    """Binning is for display only. Pairing never crosses the sample boundary."""
    xy = np.column_stack([points[:len(points)-lag, 0], points[lag:, 1]])
    hist = np.histogram2d(*xy.T, bins=BINS, range=[[-LIMIT, LIMIT]] * 2)[0]
    slope, intercept = np.polyfit(xy[:, 0], xy[:, 1], 1)
    return dict(adjustment=adjustment, lag=lag, n=len(xy), r=correlation(xy),
                slope=float(slope), intercept=float(intercept),
                thirds=[correlation(part) for part in np.array_split(xy, 3)],
                outside=len(xy) - int(hist.sum()),
                cells=[[int(i), int(j), int(hist[i, j])] for i, j in zip(*np.nonzero(hist))])


def pair_study(r):
    xy = np.column_stack([r["XOM"], r["CVX"]])
    market = r["SPY"]
    energy = np.mean([r[s] for s in ("COP", "OXY", "SLB")], axis=0)
    modes = [("raw", xy[CUT:]), ("market", residuals(xy, [market], CUT)),
             ("energy", residuals(xy, [market, energy], CUT))]
    return dict(bins=BINS, limit=LIMIT,
                panels=[panel(v, mode, lag) for mode, v in modes for lag in (0, 7)])


def read_flows(path=BEA):
    # Hash LF bytes so both Windows checkouts and Git's original validate.
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(raw).hexdigest() != BEA_HASH:
        raise ValueError("Expected Sigil's pinned BEA Use table")
    rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    header = next(row for row in rows if row[1:2] == ["Commodities/Industries"])
    codes = header[2:header.index("T001")]  # First total precedes final demand.
    if len(set(codes)) != 71 or not set(GROUPS).issubset(codes):
        raise ValueError("BEA industry column mismatch")
    flows = {}
    for row in rows:
        if row and row[0] in GROUPS:
            flows[row[0]] = {
                code: (max(0, float(value)) if value not in ("---", "") else 0)
                for code, value in zip(codes, row[2:], strict=False)
            }
    return flows


def flow_weights(flows):
    """Normalize observed cross-sector edges. Count missing industries in coverage."""
    weights = np.zeros((len(GROUPS), len(GROUPS)))
    coverage = {}
    for i, (code, (_, sector, _)) in enumerate(GROUPS.items()):
        total = sum(v for buyer, v in flows[code].items() if buyer != code)
        for j, buyer in enumerate(GROUPS):
            if GROUPS[buyer][1] != sector:
                weights[i, j] = flows[code][buyer]
        covered = weights[i].sum()
        coverage[code] = float(covered / total) if total else None
        if covered:
            weights[i] /= covered
    return weights, coverage


def label_shuffle(weights, rng):
    # Same shuffle for every supplier in a broad family to preserve dependence
    # between rows. Permute only possible outside-family buyer labels, keeping
    # coverage, nonzero count, and the multiset of weights fixed in each row.
    shuffled = weights.copy()
    sectors = np.array([sector for _, sector, _ in GROUPS.values()])
    for sector in sorted(set(sectors)):
        src = np.flatnonzero(sectors == sector)
        dst = np.flatnonzero(sectors != sector)
        shuffled[np.ix_(src, dst)] = weights[np.ix_(src, rng.permutation(dst))]
    return shuffled


def forecast_loss(target, market, cut, customer=None):
    """Predict d using only d-1. Hold coefficients and normalization fixed."""
    columns = [np.ones(len(target)), target, market]
    if customer is not None:
        columns.append(customer)
    x, y = np.column_stack(columns)[:-1], target[1:]
    beta = np.linalg.lstsq(x[:cut-1], y[:cut-1], rcond=None)[0]
    err = y[cut-1:] - x[cut-1:] @ beta
    return np.square(err / np.std(target[:cut]))


def gain(base, model):
    return float(100 * (1 - np.mean(model) / np.mean(base)))


def interval(base, model):
    """Resample 20-session circular blocks, preserving each entire date's cross section."""
    rng = np.random.default_rng(5501)
    n = len(base)
    samples = []
    for _ in range(50):
        starts = rng.integers(n, size=(100, (n + 19) // 20, 1))
        indexes = ((starts + np.arange(20)) % n).reshape(100, -1)[:, :n]
        samples.extend(100 * (1 - model[indexes].mean(1) / base[indexes].mean(1)))
    return np.quantile(samples, [0.025, 0.975]).tolist()


def network_study(r):
    weights, coverage = flow_weights(read_flows())
    codes = list(GROUPS)
    proxies = np.array([np.mean([r[s] for s in stocks], axis=0)
                        for _, _, stocks in GROUPS.values()])
    # The diagnostic retains every nonempty row. A 40% coverage gate is
    # reported separately and cannot be waived by positive forecast gains.
    targets = [(i, s) for i, code in enumerate(codes) if weights[i].sum()
               for s in GROUPS[code][2]]
    market = r["SPY"]
    baseline = np.array([forecast_loss(r[s], market, CUT) for _, s in targets])

    def scores(w):
        customer = w @ proxies
        return np.array([forecast_loss(r[s], market, CUT, customer[i]) for i, s in targets])

    model = scores(weights)
    base_day, model_day = baseline.mean(0), model.mean(0)
    actual = gain(base_day, model_day)
    rng = np.random.default_rng(55)
    placebo = sorted(gain(baseline, scores(label_shuffle(weights, rng))) for _ in range(SHUFFLES))
    low, median, high = np.quantile(placebo, [0.025, 0.5, 0.975]).tolist()
    groups = []
    for i, (code, (label, sector, symbols)) in enumerate(GROUPS.items()):
        ids = [j for j, (source, _) in enumerate(targets) if source == i]
        customers = [dict(code=codes[j], weight=float(weights[i, j]))
                     for j in np.argsort(-weights[i], kind="stable") if weights[i, j] > 0]
        groups.append(dict(code=code, label=label, sector=sector, symbols=symbols,
                           coverage=coverage[code], customers=customers,
                           gain=gain(baseline[ids], model[ids]) if ids else None))
    return dict(mapped=sum(len(g["symbols"]) for g in groups), industries=len(codes),
                stocks=len(targets), eligible=sum((coverage[codes[i]] or 0) >= COVERAGE
                                                 for i, _ in targets),
                edges=int(np.count_nonzero(weights)), baseline=float(base_day.mean()),
                model=float(model_day.mean()), gain=actual, interval=interval(base_day, model_day),
                thirds=[gain(b, m) for b, m in zip(np.split(base_day, 3), np.split(model_day, 3))],
                wins=int(np.sum(model.mean(1) < baseline.mean(1))),
                placebo=dict(count=SHUFFLES, median=median, low=low, high=high,
                             atLeast=sum(v >= actual for v in placebo), gains=placebo),
                groups=groups, unmapped=OMIT)


def rounded(value):
    if isinstance(value, float):
        return round(value, 8)
    if isinstance(value, dict):
        return {k: rounded(v) for k, v in value.items()}
    if isinstance(value, list):
        return [rounded(v) for v in value]
    return value


def build(path):
    r = load_returns(path)
    return rounded(dict(pair=pair_study(r), network=network_study(r)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("panel", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    report = build(args.panel)
    output = json.dumps(report, allow_nan=False, separators=(",", ":")) + "\n"
    if args.check:
        if SUMMARY.read_text(encoding="utf-8") != output:
            raise SystemExit("Study 53/55 aggregate differs")
        print("Verified studies 53 and 55")
    else:
        SUMMARY.parent.mkdir(parents=True, exist_ok=True)
        SUMMARY.write_text(output, encoding="utf-8", newline="\n")
        print("Wrote studies 53 and 55")


if __name__ == "__main__":
    main()
