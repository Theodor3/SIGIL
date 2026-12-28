"""Offline contest. Read only sanitized exports. No broker client or network."""
import argparse
from datetime import date, datetime, time, timezone
from hashlib import sha256
import json
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

from . import league, strategies

ET = ZoneInfo("America/New_York")
INIT, BPS = 10000., 10.
RULES = "sigil-paper-1"
BOOKS = {"momentum", "risk", "sector", "equal", "spy"}


def read(file):
    return json.loads(Path(file).read_bytes())


def write(file, data):
    content = json.dumps(data, allow_nan=False, separators=(",", ":"))
    with Path(file).open("x", encoding="utf8") as stream:
        stream.write(content + "\n")


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, allow_nan=False,
                             separators=(",", ":")).encode()).hexdigest()


def calendar(days):
    sessions = [date.fromisoformat(day) for day in days]
    if (not sessions or any(d.weekday() > 4 or d.isoformat() != s for d, s in zip(sessions, days))
            or any(not 1 <= (b-a).days <= 4 for a, b in zip(sessions, sessions[1:]))):
        raise ValueError("Expected complete ordered trading dates")
    return sessions


def matrix(rows, dates, names):
    if set(rows) != set(dates) or any(set(data) != set(names) for data in rows.values()):
        raise ValueError("Missing or unexpected price cells")
    prices = np.asarray([[rows[d][n] for n in names] for d in dates])
    if prices.dtype.kind not in "fiu" or np.any(~np.isfinite(prices)) or np.any(prices <= 0):
        raise ValueError("Bad prices")
    return prices


def check_feed(source):
    if source["feed"] != "iex" or source["adjustment"] != "all":
        raise ValueError("Use only IEX, adjustment=all")


def replay(panel, start="2026-07-09"):
    """Retrospective test. First decision close through final mark, no forced sales."""
    check_feed(panel)
    dates, names, bars = panel["dates"], panel["names"], panel["bars"]
    calendar(dates)
    if names[-1] != "SPY" or set(bars) != set(names) or any(
            set(series) != set(dates) for series in bars.values()):
        raise ValueError("Incomplete calendar or bars")
    prices = np.array([[bars[n][d] for n in names] for d in dates])
    if (prices.shape != (len(dates), len(names), 2) or prices.dtype.kind not in "iuf"
            or not np.isfinite(prices).all() or np.any(prices <= 0)):
        raise ValueError("Expected positive open/close pairs")
    i = dates.index(start)
    if i < strategies.MIN_HISTORY-1 or len(dates)-i < 3:
        raise ValueError("Insufficient history or evaluation dates")
    decisions = {}
    for t in range(i, len(dates)-1, strategies.REFRESH):
        weights = strategies.propose(dates[:t+1], names[:-1], prices[:t+1, :, 1])
        if t > i:
            del weights["spy"]
        decisions[dates[t]] = weights
    # Match the broker's last close. Never use a close price as an opening fill.
    if dates[-2] in decisions:
        raise ValueError("This replay needs a final mark without a last-day fill")
    opens = prices[i:, :, 0].copy()
    opens[-1] = prices[-1, :, 1]
    def score(bps):
        return league.run(dates[i:], names, opens, decisions, starting=INIT, bps=bps)
    result = score(BPS)
    result.update(decisions=decisions, lastMark="close", feed="iex", adjustment="all",
                  inputDigest=digest(panel), stress={str(f):score(f)["standings"] for f in [0,25]})
    return result


def freeze(source, now=None):
    """Create a complete prospective round before any of its marks are known."""
    check_feed(source)
    days = sorted(source["closes"])
    names = sorted(strategies._roster()) + ["SPY"]
    dates = calendar(days)
    sessions = source["sessions"][:strategies.REFRESH+1]
    if len(sessions) != strategies.REFRESH+1:
        raise ValueError("Need 22 future opening marks")
    first = calendar([days[-1], *sessions])[1]
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None or not (datetime.combine(dates[-1],time(16),ET) <= now <
                                  datetime.combine(first,time(9,30),ET)):
        raise ValueError("Freeze after the signal close, before the next scheduled regular open")
    if len(dates) != strategies.MIN_HISTORY:
        raise ValueError("Provide exactly the last 127 regular sessions")
    closes = matrix(source["closes"], days, names)
    weights = strategies.propose(days, names[:-1], closes)
    payload = dict(version=RULES, paperOnly=True, lockedUtc=now.astimezone(timezone.utc).isoformat(),
                   feed="iex", adjustment="all", asof=days[-1], sessions=sessions, names=names,
                   starting=INIT, bps=BPS, weights=weights, sourceDigest=digest(source))
    return dict(**payload, digest=digest(payload))


def grade(frozen, marks, expected, now=None):
    """Replay only an unbroken prefix of the preannounced opening marks."""
    payload = {k:v for k,v in frozen.items() if k != "digest"}
    if digest(payload) != expected or frozen.get("digest") != expected:
        raise ValueError("Compare the round to its separately recorded digest")
    check_feed(frozen)
    check_feed(marks)
    sessions, names = frozen["sessions"], frozen["names"]
    if (frozen["paperOnly"] is not True or frozen["version"] != RULES or
            set(frozen["weights"]) != BOOKS or len(sessions) != strategies.REFRESH+1 or
            names != sorted(strategies._roster()) + ["SPY"] or
            frozen["starting"] != INIT or frozen["bps"] != BPS):
        raise ValueError("Invalid round")
    when = calendar([frozen["asof"], *sessions])
    if datetime.fromisoformat(frozen["lockedUtc"]) >= datetime.combine(when[1], time(9,30), ET):
        raise ValueError("Late decision")
    rows = marks["opens"]
    days = sorted(rows)
    if not days or days != sessions[:len(days)]:
        raise ValueError("Incomplete or out-of-round marks")
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None or now < datetime.combine(when[len(days)], time(16), ET):
        raise ValueError("Use completed session bars only")
    prices = matrix(rows, days, names)
    # A zero-position opening balance carries no performance or price information.
    first = frozen["asof"]
    result = league.run([first, *days], names, np.vstack([prices[0], prices]),
                        {first:frozen["weights"]}, starting=INIT, bps=BPS)
    result.update(digest=expected, marksDigest=digest(marks),
                  status="complete" if days == sessions else "partial", lastMark="open")
    return result


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", choices=["freeze","replay","grade"])
    cli.add_argument("source", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--round", type=Path)
    cli.add_argument("--digest")
    args = cli.parse_args()
    data = read(args.source)
    if args.mode == "grade":
        if not args.round or not args.digest:
            cli.error("grade requires --round and --digest")
        result = grade(read(args.round), data, args.digest)
    elif args.mode == "replay":
        result = replay(data)
    else:
        result = freeze(data)
    write(args.output, result)
    print(result.get("digest", result.get("inputDigest")), result.get("status", args.mode))


if __name__ == "__main__":
    main()
