"""Single-session, integer millisecond clocks. Prices are integer cents."""
from collections import Counter
from dataclasses import dataclass
from itertools import groupby


@dataclass(frozen=True)
class Tick:
    side: str
    at: int
    received: int
    price: int | None


def prior_close(rows, event):
    """(close, received, price) revisions available strictly before the event."""
    if type(event) is not int:
        raise ValueError("Invalid event time")
    visible = {}
    for close, received, price in rows:
        if type(received) is not int:
            raise ValueError("Unknown receipt")
        if received >= event:
            continue
        if type(close) is not int or close > received:
            raise ValueError("Invalid close")
        visible.setdefault((close, received), []).append(price)
    if not visible:
        return None
    values = visible[max(visible)]
    if any(type(v) is not int or v <= 0 or v != values[0] for v in values):
        raise ValueError("Invalid or conflicting close")
    return values[0]


def _update(book, tick):
    if type(tick.at) is not int or tick.at > tick.received or tick.side not in ("bid", "ask"):
        raise ValueError("Invalid visible tick")
    rank = tick.at, tick.received
    previous = book.get(tick.side)
    if previous is None or rank > previous[0]:
        book[tick.side] = rank, tick.price
    elif rank == previous[0] and (
        type(tick.price) is not type(previous[1]) or tick.price != previous[1]
    ):
        book[tick.side] = rank, None


def _quality(book, now, max_age):
    for side in ("bid", "ask"):
        if side not in book:
            return "missing_" + side
        (at, _), price = book[side]
        if type(price) is not int or price <= 0:
            return "invalid_" + side
        if now - at > max_age:
            return "stale_" + side
    bid, ask = book["bid"][1], book["ask"][1]
    if bid >= ask:
        return "locked" if bid == ask else "crossed"
    return None


def snapshot(tape, now, *, start=None, max_age=2000):
    """A decision includes receipts at now. A bar [start, now) excludes them."""
    if (type(now) is not int or type(max_age) is not int or max_age < 0
            or (start is not None and (type(start) is not int or start >= now))):
        raise ValueError("Invalid snapshot clock or freshness limit")
    book = {}
    for tick in tape:
        if type(tick.received) is not int:
            raise ValueError("Unknown receipt")
        if tick.received > now or (start is not None and tick.received == now):
            continue
        if type(tick.at) is not int:
            raise ValueError("Unknown timestamp")
        if start is None or tick.at >= start:
            _update(book, tick)
    reason = _quality(book, now, max_age)
    if reason:
        return None, reason
    return (book["bid"][1], book["ask"][1]), None


@dataclass(frozen=True)
class Fill:
    elapsed_ms: int
    price: int
    benchmark: int


def first_match(stock, market, side, *, window=60_000, max_age=2000):
    """First synchronized executable pair in [0, window), with no carry-in.

    Process tied receipts together. Count one rejection per attempted instant,
    using the first failure. Both instruments must match on both side clocks.
    """
    if side not in ("bid", "ask") or type(window) is not int or window <= 0:
        raise ValueError("Invalid execution side or window")
    if type(max_age) is not int or max_age < 0:
        raise ValueError("Invalid freshness limit")
    events = []
    for symbol, tape in (("stock", stock), ("market", market)):
        for tick in tape:
            if type(tick.received) is not int:
                raise ValueError("Unknown receipt")
            if not 0 <= tick.received < window:
                continue
            events.append((tick.received, symbol, tick))
    books = {"stock": {}, "market": {}}
    rejected = Counter()
    events.sort(key=lambda e: e[0])
    for now, batch in groupby(events, key=lambda e: e[0]):
        updated = False
        for _, symbol, tick in batch:
            if type(tick.at) is not int:
                raise ValueError("Unknown timestamp")
            if tick.at < 0:
                continue
            _update(books[symbol], tick)
            updated = True
        if not updated:
            continue
        for symbol, book in books.items():
            reason = _quality(book, now, max_age)
            if reason:
                rejected[symbol + "_" + reason] += 1
                break
        else:
            x, y = books["stock"], books["market"]
            if any(x[s][0][0] != y[s][0][0] for s in ("bid", "ask")):
                rejected["benchmark_time_mismatch"] += 1
                continue
            return Fill(now, x[side][1], y[side][1]), dict(rejected)
    if not rejected:
        rejected["empty_window"] += 1
    return None, dict(rejected)
