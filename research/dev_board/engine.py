"""Daily adjusted closes for offline exploration only.

Use one consistent equity calendar, a point-in-time universe and independently
audited adjustments. A CSV cannot establish vintage or survivorship integrity.
The benchmark supplies the session calendar. Split is the first holdout date.
"""

import csv
import math
import re
from datetime import date, datetime, timedelta, timezone
from itertools import product
from statistics import fmean


def _day(value):
    return date.fromisoformat(value.strip())


def _known(value, day):
    if not value:
        return day  # Caller attests availability on the observation date.
    if len(value) == 10:
        return _day(value)
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("available_at timestamps require a UTC offset")
    # Latest possible Eastern calendar date, conservative by one hour in winter.
    return stamp.astimezone(timezone(timedelta(hours=-4))).date()


def _read(path):
    series = {}
    with open(path, newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        fields = reader.fieldnames or []
        if not {"symbol", "date", "close"} <= set(fields) or len(set(fields)) != len(fields):
            raise ValueError("Expected unique CSV headers including date,symbol,close")
        for row in reader:
            try:
                if None in row or None in row.values():
                    raise ValueError("wrong column count")
                symbol = row["symbol"].strip().upper()
                if not re.fullmatch(r"[A-Z0-9^][A-Z0-9.^=_/-]{0,39}", symbol):
                    raise ValueError("invalid symbol")
                day = _day(row["date"])
                price = float(row["close"])
                known = _known(row.get("available_at", "").strip(), day)
                if not math.isfinite(price) or price <= 0 or known < day:
                    raise ValueError("invalid close or premature availability")
                bars = series.setdefault(symbol, {})
                if day in bars:
                    raise ValueError("duplicate symbol/date")
                bars[day] = (price, known)
            except ValueError as exc:
                raise ValueError(f"CSV line {reader.line_num}: {exc}") from exc
    return series


def _summary(values):
    return {
        "n": len(values),
        "mean_bps": fmean(values) if values else None,
        "hit_rate": fmean(x > 0 for x in values) if values else None,
    }


def _sample(days, bars, index, lookback, hold, sign, cost):
    values = []
    unresolved = 0
    next_signal = lookback
    for i in range(lookback, len(days) - hold - 1):
        if i < next_signal:
            continue
        signal = days[i]
        prior = bars.get(days[i - lookback])
        current = bars.get(signal)
        if not prior or not current or max(prior[1], current[1]) > signal:
            continue
        if sign * (current[0] - prior[0]) <= 0:
            continue
        entry, exit_day = days[i + 1], days[i + 1 + hold]
        next_signal = i + 1 + hold
        # Never silently drop a delisting or missing fill to earn review.
        if any(d not in dataset or dataset[d][1] > days[-1]
               for dataset in (bars, index) for d in (entry, exit_day)):
            unresolved += 1
            continue
        relative = bars[exit_day][0] / bars[entry][0] - index[exit_day][0] / index[entry][0]
        excess = 10_000 * relative - cost
        if not math.isfinite(excess):
            raise ValueError("Non-finite return, check adjusted closes")
        values.append(excess)
    return _summary(values), unresolved


def evaluate(path: str, split: str, benchmark: str, cost_bps: float) -> list[dict]:
    """Long-only continuation/rebound grid. Cost is round trip per position.

    Both samples start cold. Neither features nor trade windows cross the split.
    Hit rate is the fraction beating the matched benchmark after costs.
    Scores are descriptive, with no correction for correlated multiple trials.
    """
    cutoff = _day(split)
    if not math.isfinite(cost_bps) or not 0 <= cost_bps <= 10_000:
        raise ValueError("Expected round-trip cost between 0 and 10000 bps")
    series = _read(path)
    benchmark = benchmark.strip().upper()
    index = series.pop(benchmark, None)
    if not index or not series or not min(index) < cutoff <= max(index):
        raise ValueError("Need a target and benchmark with split inside benchmark history")
    calendar = sorted(index)
    windows = ([d for d in calendar if d < cutoff], [d for d in calendar if d >= cutoff])
    rows = []
    for symbol, bars in sorted(series.items()):
        if not bars.keys() <= index.keys():
            raise ValueError(f"{symbol} contains sessions absent from {benchmark}")
        for lookback, hold, sign in product((5, 20, 60), (5, 20), (1, -1)):
            kind = "momentum" if sign == 1 else "reversal"
            rule = dict(kind=kind, lookback=lookback, hold=hold, benchmark=benchmark,
                        cost_bps=cost_bps, entry="next_close", side="long")
            (train, missing_a), (holdout, missing_b) = [
                _sample(days, bars, index, lookback, hold, sign, cost_bps)
                for days in windows
            ]
            if missing_a + missing_b:
                status, reason = "insufficient", f"{missing_a + missing_b} missing or late trade windows"
            elif train["n"] < 20 or holdout["n"] < 10:
                status, reason = "insufficient", "Need 20 train and 10 holdout trades"
            elif min(train["mean_bps"], holdout["mean_bps"]) <= 0:
                status, reason = "rejected", "Net mean excess must be positive in both samples"
            else:
                status = "review"
                reason = "Positive in both samples. Multiple trials, needs fresh independent data."
            rows.append(dict(
                id=f"daily-v1-{symbol}-{benchmark}-{kind}-{lookback}-{hold}",
                title=f"{symbol} · {lookback}d {kind} · hold {hold}d",
                symbol=symbol, rule=rule, train=train, holdout=holdout,
                status=status, reason=reason,
            ))
    return rows
