"""Read-only IEX marks for one frozen round. No brokerage or application imports.

A restart recomputes from a single adjusted vintage. The cache holds only the
sanitized score and status. Proposals, scoring and any account activity are
deliberately separate from this retrieval loop.
"""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import date, datetime, time, timedelta, timezone
import json
from math import isfinite
import re
from zoneinfo import ZoneInfo


_URL = "https://data.alpaca.markets/v2/stocks/bars"
_ET = ZoneInfo("America/New_York")
_ATTEMPTS = 3


def _trading_days(start, end, closed):
    # The pinned windows include only the following full-session holidays.
    day, last = date.fromisoformat(start), date.fromisoformat(end)
    days = []
    while day <= last:
        if day.weekday() < 5 and day.isoformat() not in closed:
            days.append(day.isoformat())
        day += timedelta(days=1)
    return days


_SESSIONS = _trading_days("2026-12-28", "2027-01-28", {"2027-01-01", "2027-01-18"})
_WARMUP = _trading_days("2026-06-26", "2026-12-24", {"2026-07-03", "2026-09-07", "2026-11-26"})


def _now():
    return datetime.now(timezone.utc)


def _boundary(day, hour):
    return datetime.combine(date.fromisoformat(day), time(hour), _ET).isoformat()


def _expected(now):
    local = now.astimezone(_ET)
    # All 22 forward sessions have a scheduled 16:00 close.
    cutoff = local.date() if local.time() >= time(16, 20) else local.date() - timedelta(days=1)
    return next((d for d in reversed(_SESSIONS) if d <= cutoff.isoformat()), None)


def _unique(fields):
    obj = dict(fields)
    if len(fields) != len(obj):
        raise ValueError("Duplicate field")
    return obj


def _aligned(response, names, warmup, days):
    """Validate every row before stopping all books at the first missing cell."""
    if response.get("next_page_token") is not None:
        raise ValueError("Incomplete page")
    series = response["bars"]
    if not isinstance(series, dict) or not series.keys() <= set(names):
        raise ValueError("Unexpected symbol")
    expected = set(warmup + days)
    result = {}
    for ticker in names:
        rows = series.get(ticker, [])
        if not isinstance(rows, list) or len(rows) > len(expected):
            raise ValueError("Invalid series")
        prices = result[ticker] = {}
        previous = ""
        for row in rows:
            stamp = datetime.fromisoformat(row["t"])
            if stamp.tzinfo is None:
                raise ValueError("Naive timestamp")
            local = stamp.astimezone(_ET)
            day = local.date().isoformat()
            if day not in expected or day <= previous or local.time() != time(0):
                raise ValueError("Unaligned daily bar")
            op, high, low, close, volume = cells = [row[k] for k in ("o","h","l","c","v")]
            if (any(type(v) not in (float, int) or not isfinite(v) or v <= 0 for v in cells)
                    or low > min(op, close) or high < max(op, close)):
                raise ValueError("Invalid daily price or volume")
            prices[day] = [op, close]
            previous = day
    if any(d not in prices for d in warmup for prices in result.values()):
        return None, None, "incomplete_warmup"
    n = next((i for i, d in enumerate(days)
              if any(d not in prices for prices in result.values())), len(days))
    if not n:
        return None, None, "incomplete_session"
    if n < len(days):
        result = {s: {d: rows[d] for d in warmup + days[:n]} for s, rows in result.items()}
    return result, days[n-1], "incomplete_session" if n < len(days) else None


class PaperFeed:
    """One background writer, snapshot-only readers. Never refresh on a GET."""

    def __init__(self, spec, scorer, *, energy_proxies=False):
        names = spec["names"]
        if (not isinstance(names, list) or len(names) != 37 or "SPY" not in names
                or any(not isinstance(name, str) or not re.fullmatch(r"[A-Z]{1,5}", name)
                       for name in names) or len(set(names)) != 37
                or spec["sessions"] != _SESSIONS or ("warmup" in spec and spec["warmup"] != _WARMUP)):
            raise ValueError("Unexpected paper round")
        self._spec = deepcopy(spec)
        # Never let an absent ETF remove a mark from the original competition.
        # Only the separate directional instance requests the two fixed proxies.
        self._names = list(names)
        if energy_proxies:
            if set(names) & {"USO", "UNG"}:
                raise ValueError("Energy proxies must be outside the stock roster")
            self._names.extend(["USO", "UNG"])
        self._score = scorer
        self._status = dict(state="waiting", asof=None, expected=None,
                            checkedUtc=None, result=None, error=None)
        self._attempts = 0
        self._lock = asyncio.Lock()

    def snapshot(self):
        return deepcopy(self._status)

    async def _request(self, key, secret, first, last):
        import httpx

        # No ambient proxies, account calls, redirects or client-selected URLs.
        async with httpx.AsyncClient(timeout=20, follow_redirects=False, trust_env=False) as client:
            return await client.get(
                _URL, headers={"APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret},
                params={"symbols": ",".join(self._names), "timeframe": "1Day",
                        "start": _boundary(first, 0), "end": _boundary(last, 16),
                        "limit": 10000, "sort": "asc", "feed": "iex",
                        "currency": "USD", "adjustment": "all", "asof": last},
            )

    def _fail(self, reason):
        # Never emit provider bodies, exception text, request headers or prices.
        self._status.update(error=reason, state="partial" if self._status["asof"] else "unavailable")

    async def _poll(self, key, secret):
        async with self._lock:
            now = _now()
            expected = _expected(now)
            status = self._status
            if status["asof"] == _SESSIONS[-1]:
                return
            if status["expected"] != expected:
                self._attempts = 0
                status.update(expected=expected)
            if not all(isinstance(x, str) and x.strip() for x in (key, secret)):
                status.update(state="missing_config", error="missing_keys")
                return
            if expected is None or (status["asof"] and expected <= status["asof"]):
                return
            if self._attempts >= _ATTEMPTS:
                return
            self._attempts += 1
            status.update(checkedUtc=now.isoformat())
            if status["asof"]:
                self._fail("refreshing")
            days = _SESSIONS[:_SESSIONS.index(expected)+1]
            warmup = self._spec.get("warmup", [])
            try:
                response = await self._request(key, secret, (warmup or days)[0], expected)
            except Exception:
                self._fail("fetch_failed")
                return
            if response.status_code != 200:
                self._fail({401: "access_denied", 403: "access_denied", 429: "rate_limited"}
                           .get(response.status_code, "http_error"))
                return
            try:
                payload = json.loads(response.content, object_pairs_hook=_unique)
                bars, asof, error = _aligned(payload, self._names, warmup, days)
            except Exception:
                self._fail("invalid_bars")
                return
            if bars is None or (status["asof"] and asof <= status["asof"]):
                self._fail(error or "stale_data")
                return
            try:
                result = self._score(deepcopy(self._spec), bars)
                if not isinstance(result, dict):
                    raise ValueError("Scores must be an object")
                json.dumps(result, allow_nan=False)
            except Exception:
                self._fail("score_failed")
                return
            state = "partial" if error else ("complete" if asof == _SESSIONS[-1] else "ready")
            status.update(state=state, asof=asof, result=result, error=error)

    async def loop(self, key, secret):
        """Run as an isolated task. Cancellation propagates through sleep and HTTP."""
        while True:
            await self._poll(key, secret)
            if self._status["state"] in {"complete", "missing_config"}:
                return
            if self._status["expected"] == _SESSIONS[-1] and self._attempts >= _ATTEMPTS:
                return
            await asyncio.sleep(1800)
