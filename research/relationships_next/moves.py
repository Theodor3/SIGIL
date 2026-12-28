"""Studies 52 and 54. Reproduce the aggregate web charts from the private Study 51 panel.

The historical split is reused and the ticker universe was selected retrospectively.
No signals, positions, individual prices or order simulation. Use --check for a read-only run.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np


PANEL_SHA256 = "f8be6b46debe795a44d169bab4a84deb66a546e8837b36f07ca928e7151a4705"
OUTPUT = Path(__file__).resolve().parents[2] / "web/src/components/Spillovers/moves.json"
CUT = 1610
WINDOWS = (1, 5, 22)
DRAWS = 10_000
BLOCK = 20
SEED = 51
DECAY = .94


def read_panel(path):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != PANEL_SHA256:
        raise ValueError("Expected the unmodified Study 51 panel")
    rows = json.loads(raw)["rows"]
    symbols = [s for s in rows[0] if s not in ("date", "SPY", "CORN", "DBA")]
    close = np.array([[r[s] for s in symbols + ["SPY"]] for r in rows], dtype=float)
    dates = [r["date"] for r in rows[1:]]
    if (close.shape != (2301, 37) or not np.isfinite(close).all() or (close <= 0).any()
            or dates != sorted(set(dates)) or dates[CUT] != "2023-05-19"):
        raise ValueError("Invalid aligned adjusted-close panel")
    returns = 100 * (close[1:] / close[:-1] - 1)
    return dates, symbols, returns[:, :-1], returns[:, -1:]


def normalize(stocks, cut):
    scale = np.abs(stocks[:cut]).mean(axis=0)
    if not np.isfinite(scale).all() or (scale <= 0).any():
        raise ValueError("Each ticker needs nonzero training variation")
    return stocks / scale


def others(z):
    """Average magnitude of the other standardized stocks on each date."""
    if z.shape[1] < 2:
        raise ValueError("Need a peer")
    a = np.abs(z)
    return (a.sum(axis=1, keepdims=True) - a) / (a.shape[1] - 1)


def history(x):
    """Row d predicts return d. Each feature ends at d-1, including at the split."""
    cols = x.shape[1]
    sums = np.vstack((np.zeros(cols), np.abs(x).cumsum(axis=0)))
    features = [np.vstack((np.full((w, cols), np.nan), (sums[w:-1] - sums[:-w-1]) / w))
                for w in WINDOWS]
    return features + [np.vstack((np.full(cols, np.nan), x[:-1]))]


def design(z, spy):
    own = history(z)
    market = history(spy)
    peers = history(others(z))[:3]
    return np.stack([np.ones_like(z), *own,
                     *[np.broadcast_to(v, z.shape) for v in market], *peers], axis=-1)


def predict(x, y, train, test):
    """Independent OLS for each ticker with a single fit on training targets."""
    pred = np.empty_like(y[test], dtype=float)
    for i in range(y.shape[1]):
        beta = np.linalg.lstsq(x[train, i], y[train, i], rcond=None)[0]
        pred[:, i] = x[test, i] @ beta
    return pred


def draw_starts(n):
    return np.random.default_rng(SEED).integers(0, n, size=(DRAWS, (n + BLOCK - 1) // BLOCK))


def resample_total(daily, starts, block=BLOCK):
    """Circular moving blocks. Resample whole dates together, truncating the final block."""
    n = len(daily)
    if not 0 < block <= n or starts.shape[1] != (n + block - 1) // block:
        raise ValueError("Invalid resampling window")
    cs = np.r_[0, np.cumsum(np.r_[daily, daily[:block]], dtype=float)]
    full, part = divmod(n, block)
    idx = starts[:, :full]
    out = (cs[idx + block] - cs[idx]).sum(axis=1)
    if part:
        out += cs[starts[:, -1] + part] - cs[starts[:, -1]]
    return out


def number(x):
    return round(float(x), 6)


def improvement(a, b):
    if np.any(a <= 0):
        raise ValueError("Undefined gain against a zero baseline loss")
    return 100 * (1 - b / a)


def score(base, candidate, starts, symbols=None):
    """Loss reduction, with percentile intervals conditional on fitted models."""
    a, b = base.mean(axis=1), candidate.mean(axis=1)
    gains = improvement(base.mean(axis=0), candidate.mean(axis=0))
    draws = improvement(resample_total(a, starts), resample_total(b, starts))
    low, high = np.quantile(draws, [.025, .975])
    result = {
        "mse": number(b.mean()),
        "gain": number(improvement(a.mean(), b.mean())),
        "low": number(low), "high": number(high),
        "wins": int((gains > 0).sum()),
        "thirds": [number(improvement(a[g].mean(), b[g].mean()))
                   for g in np.array_split(np.arange(len(a)), 3)],
    }
    if symbols is not None:
        result["byStock"] = [{"ticker": ticker, "gain": number(gain)}
                             for ticker, gain in zip(symbols, gains, strict=True)]
    return result


def exponential_mean(magnitudes):
    """One-step lag. Initialize day 1 with day 0, then update through the test period."""
    prediction = np.full(magnitudes.shape, np.nan)
    prediction[1] = magnitudes[0]
    for d in range(2, len(prediction)):
        prediction[d] = DECAY * prediction[d-1] + (1 - DECAY) * magnitudes[d-1]
    return prediction


def forecast_study(z, x, train, test, starts, symbols):
    # Columns: intercept, own history (4), SPY history (4), peer magnitudes (3).
    models = [{"key": k} for k in ("constant", "own", "spy", "peers")]
    increment = {}
    for task, target in (("magnitude", np.abs(z)), ("signed", z)):
        losses = []
        for model, width in zip(models, [1, 5, 9, 12], strict=True):
            pred = predict(x[:, :, :width], target, train, test)
            if task == "magnitude":
                pred = np.maximum(pred, 0)
            losses.append((pred - target[test]) ** 2)
            model[task] = score(losses[0], losses[-1], starts, symbols)
        increment[task] = score(losses[2], losses[3], starts, symbols)
        if task == "magnitude":
            # Post-hoc sensitivity only. Decay is fixed, never chosen by test error.
            ewma_loss = (exponential_mean(target)[test] - target[test]) ** 2
            sensitivity = score(losses[0], ewma_loss, starts)
            comparison = score(ewma_loss, losses[1], starts)
            ewma = {
                "decay": DECAY,
                **{key: sensitivity[key] for key in ("gain", "low", "high")},
                "ownVsEwma": {k: v for k, v in comparison.items() if k != "mse"},
            }
    return {"models": models, "peerIncrement": increment, "ewma": ewma}


def flags(z, lagged_peers, train):
    """Thresholds use the same 1,588 aligned training rows as the regressions."""
    shock = lagged_peers >= np.quantile(lagged_peers[train], .9, axis=0)
    hit = np.abs(z) > np.quantile(np.abs(z[train]), .9, axis=0)
    return shock, hit


def counts(group, hit, z):
    n = int(group.sum())
    yes = group & hit
    pos, neg = int((yes & (z > 0)).sum()), int((yes & (z < 0)).sum())

    def rate(value):
        return number(100 * value / n) if n else None

    return {
        "n": n, "dates": int(group.any(axis=1).sum()), "hits": pos + neg,
        "up": pos, "down": neg, "rate": rate(pos + neg),
        "upRate": rate(pos), "downRate": rate(neg),
    }


def gap_interval(shock, hit, starts):
    def rates(mask):
        n = resample_total(mask.sum(axis=1), starts)
        events = resample_total((mask & hit).sum(axis=1), starts)
        return np.divide(events, n, out=np.full_like(n, np.nan), where=n > 0)

    gaps = 100 * (rates(shock) - rates(~shock))
    valid = gaps[np.isfinite(gaps)]
    if not len(valid):
        raise ValueError("No bootstrap samples contain both groups")
    low, high = np.quantile(valid, [.025, .975])
    return {"value": number(100 * (hit[shock].mean() - hit[~shock].mean())),
            "low": number(low), "high": number(high), "validDraws": len(valid)}


def leave_one_out(shock, hit):
    """Post-hoc influence check. Omit each exposed date from BOTH groups together."""
    exposed = shock.any(axis=1)

    def rates(mask):
        n = mask.sum() - mask[exposed].sum(axis=1)
        events = mask & hit
        yes = events.sum() - events[exposed].sum(axis=1)
        if not len(n) or (n == 0).any():
            raise ValueError("Insufficient dates for leave-one-out comparison")
        return yes / n

    gaps = 100 * (rates(shock) - rates(~shock))
    return [number(gaps.min()), number(gaps.max())]


def tail_study(z, x, train, test, starts):
    # x[...,9] is the previous day's mean normalized magnitude, excluding the target.
    shock, hit = flags(z, x[:, :, 9], train)

    def groups(rows):
        return {key: counts(mask[rows], hit[rows], z[rows])
                for key, mask in (("shock", shock), ("other", ~shock))}

    # Sensitivity: does a binary shock warning improve a clipped linear probability
    # model after including the stock's own history and SPY? Brier loss, no trades.
    base = x[:, :, :9]
    plus = np.concatenate([base, shock[:, :, None]], axis=2)
    losses = [(np.clip(predict(features, hit, train, test), 0, 1) - hit[test]) ** 2
              for features in (base, plus)]
    brier = score(*losses, starts)
    brier["base"] = number(losses[0].mean())
    brier["withShock"] = brier.pop("mse")
    return {
        **groups(test),
        "gap": gap_interval(shock[test], hit[test], starts),
        "leaveOneOut": leave_one_out(shock[test], hit[test]),
        "thirds": [groups(g) for g in np.array_split(test, 3)],
        "brier": brier,
    }


def summarize(path):
    dates, symbols, stocks, spy = read_panel(path)
    train, test = np.arange(max(WINDOWS), CUT), np.arange(CUT, len(dates))
    z = normalize(stocks, CUT)
    x, starts = design(z, spy), draw_starts(len(test))
    return {
        "trainSessions": CUT, "fitSessions": len(train), "testSessions": len(test),
        "stocks": len(symbols), "first": dates[CUT], "last": dates[-1],
        "periods": [{"first": dates[g[0]], "last": dates[g[-1]]} for g in np.array_split(test, 3)],
        "bootstrap": {"block": BLOCK, "draws": DRAWS, "seed": SEED},
        **forecast_study(z, x, train, test, starts, symbols),
        "tail": tail_study(z, x, train, test, starts),
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("panel", type=Path, help="Private Study 51 equities.json")
    cli.add_argument("--check", action="store_true", help="Compare with saved charts without writing")
    args = cli.parse_args()
    result = summarize(args.panel)
    content = json.dumps(result, indent=2, allow_nan=False) + "\n"
    if args.check:
        if json.loads(OUTPUT.read_text(encoding="utf-8")) != result:
            raise SystemExit("Study 52 or 54 aggregate mismatch")
        print("Verified Studies 52 and 54 against the frozen panel.")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(content, encoding="utf-8", newline="\n")
        print("Published aggregate-only moves.json locally.")


if __name__ == "__main__":
    main()
