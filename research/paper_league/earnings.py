"""Paper-only post-filing seasonal earnings surprise. No I/O or app dependencies."""
from bisect import bisect_right
from math import isfinite
from statistics import median

VERSION = "sec-quarter-surprise-1"
WINDOW = 8
LIFETIME = 63


def unexpected(previous, current):
    """Two robust scales of unexpected seasonal change exhaust the tilt."""
    if len(previous) != WINDOW or any(
            type(r) not in (int, float) or not isfinite(r) or abs(r) > 1
            for r in [*previous, current]):
        raise ValueError("Expected bounded seasonal changes and a complete lookback")
    center = median(previous)
    spread = max(0.10, 1.4826 * median(abs(r-center) for r in previous))
    return max(-1., min(1., (current-center)/(2*spread)))


def _active(dates, names, context):
    packet = context.get("earnings")
    if not packet:
        return {}
    if packet["version"] != VERSION:
        raise ValueError("Unrecognized filing snapshot")
    if not dates or any(d >= e for d,e in zip(dates,dates[1:])):
        raise ValueError("Need increasing decision dates")
    decision = dates[-1]
    out = {}
    for symbol in names:
        rows = [r for r in packet["rows"].get(symbol, ())
                if r[0] < decision and r[0] <= packet["asof"]]
        if len(rows) < WINDOW + 1:
            continue
        window = rows[-WINDOW-1:]
        if any(a[0] >= b[0] or a[1] >= b[1] for a,b in zip(window,window[1:])):
            raise ValueError("Unordered filing series")
        filed = window[-1][0]
        # Never use the filing day's close. A decision at the next complete
        # close can first affect the opening mark after that decision.
        if filed < dates[0]:
            continue  # no calendar to prove age
        age = len(dates)-bisect_right(dates, filed)-1
        if age >= LIFETIME:
            continue
        score = unexpected([r[3] for r in window[:-1]], window[-1][3])
        out[symbol] = (score*(LIFETIME-age)/LIFETIME, filed)
    return out


def signal(dates, names, closes, context):
    """Ignore prices. The common engine handles portfolio constraints and marks."""
    return {k:v[0] for k,v in _active(dates,names,context).items()}


def explain(dates, names, closes, context):
    active = _active(dates, names, context)
    asof = (context.get("earnings") or {}).get("asof")
    if not active:
        return "No eligible SEC quarterly EPS surprises. No earnings tilt."
    ticker = max(sorted(active), key=lambda k:abs(active[k][0]))
    score, filed = active[ticker]
    return (f"{len(active)}/{len(names)} eligible. {ticker} {score:+.2f} from {filed}. "
            f"Seasonal EPS vs prior history, no analyst estimates. "
            f"SEC filings frozen through {asof}, tilts expire after 63 sessions.")
