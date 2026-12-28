"""Synthetic paper feed checks. No settings, app lifecycle or real HTTP client."""
import asyncio
from datetime import datetime, time, timezone, date
import json
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
from zoneinfo import ZoneInfo

from api import paper_feed as feed


NAMES = ["T" + a + b for a in "ABCDEF" for b in "ABCDEF"] + ["SPY"]
DAYS = feed._SESSIONS
SPEC = {"names": NAMES, "sessions": DAYS}
FIRST = "2026-12-28T21:20:00Z"
SECOND = "2026-12-29T21:20:00Z"
THIRD = "2026-12-30T21:20:00Z"
FOURTH = "2026-12-31T21:20:00Z"
FINAL = "2027-01-28T21:20:00Z"


def packet(days):
    def stamp(day):
        et = datetime.combine(date.fromisoformat(day), time(), ZoneInfo("America/New_York"))
        return et.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    stamps = [stamp(day) for day in days]
    return {"bars": {s: [dict(t=t, o=100, h=110, l=90, c=105, v=250)
                         for t in stamps] for s in NAMES}, "next_page_token": None}


def response(data, code=200):
    return SimpleNamespace(content=json.dumps(data).encode(), status_code=code)


class PaperFeedCase(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.scorer = Mock(return_value={"returns": [1.2]})
        self.book = feed.PaperFeed(SPEC, self.scorer)
        self.client = AsyncMock()
        self.client.__aenter__.return_value = self.client
        self.http = Mock(return_value=self.client)
        self.enterContext(patch.dict(sys.modules, {"httpx": SimpleNamespace(AsyncClient=self.http)}))

    async def poll(self, when, book=None):
        with patch.object(feed, "_now", return_value=datetime.fromisoformat(when)):
            await (book or self.book)._poll("fake-key", "fake-secret")
        return (book or self.book).snapshot()

    async def test_no_http_before_close_or_without_configuration(self):
        self.assertEqual((await self.poll("2026-12-28T21:19:59Z"))["state"], "waiting")
        with patch.object(feed, "_now", return_value=datetime.fromisoformat(FIRST)):
            await self.book.loop(" ", None)
        self.assertEqual(self.book.snapshot()["state"], "missing_config")
        self.http.assert_not_called()

    async def test_pinned_data_only_request_cache_and_isolation(self):
        self.client.get.return_value = response(packet(DAYS[:1]))
        await asyncio.gather(self.poll(FIRST), self.poll(FIRST))
        status = await self.poll("2026-12-29T21:19:59Z")
        self.assertEqual(status["asof"], DAYS[0])
        self.assertEqual(status["state"], "ready")
        self.assertEqual(status["expected"], DAYS[0])
        self.assertIsNone(status["error"])
        self.assertEqual(status["checkedUtc"], "2026-12-28T21:20:00+00:00")
        self.client.get.assert_awaited_once()
        self.assertFalse(self.http.call_args.kwargs["follow_redirects"])
        self.assertFalse(self.http.call_args.kwargs["trust_env"])
        args, opts = self.client.get.call_args
        self.assertEqual(args, ("https://data.alpaca.markets/v2/stocks/bars",))
        params = opts["params"]
        self.assertEqual(params["symbols"].split(","), NAMES)
        self.assertEqual([params[k] for k in ("feed", "adjustment", "timeframe")],
                         ["iex", "all", "1Day"])
        self.assertEqual(params["start"], "2026-12-28T00:00:00-05:00")
        self.assertEqual(params["end"], "2026-12-28T16:00:00-05:00")
        self.assertEqual(self.scorer.call_args.args[1]["SPY"], {DAYS[0]: [100, 105]})
        self.assertNotIn("fake", json.dumps(status))
        status["result"]["returns"].append(55)
        self.assertEqual(self.book.snapshot()["result"]["returns"], [1.2])

    async def test_warmup_and_cold_restart_recreate_once(self):
        warm = feed._WARMUP
        self.assertEqual((len(warm), len(DAYS)), (127, 22))
        self.assertNotIn("2026-07-03", warm)
        self.assertNotIn("2027-01-18", DAYS)
        book = feed.PaperFeed(dict(SPEC, warmup=warm), self.scorer)
        data = packet(warm + DAYS)
        saved = data["bars"]["SPY"].pop(0)
        self.client.get.return_value = response(data)
        self.assertEqual((await self.poll(FINAL, book))["error"], "incomplete_warmup")
        self.scorer.assert_not_called()
        data["bars"]["SPY"].insert(0, saved)
        self.client.get.return_value = response(data)
        status = await self.poll(FINAL, book)
        self.assertEqual(status["state"], "complete")
        self.assertEqual(status["asof"], "2027-01-28")
        params = self.client.get.call_args.kwargs["params"]
        self.assertEqual(params["start"], "2026-06-26T00:00:00-04:00")
        self.assertEqual(params["limit"], 10000)
        expected = self.scorer.call_args.args[1]
        self.assertEqual(sum(map(len, expected.values())), 5513)
        self.assertEqual(list(expected["SPY"]), warm + DAYS)
        self.assertEqual(await self.poll("2028-03-09T10:00:00Z", book), status)
        self.assertEqual(self.client.get.await_count, 2)

    async def test_gap_drops_later_marks_for_every_symbol_and_retains_prior_result(self):
        data = packet(DAYS[:3])
        data["bars"][NAMES[1]].pop(1)
        self.client.get.return_value = response(data)
        status = await self.poll(THIRD)
        self.assertEqual([status[k] for k in ("state", "asof", "expected", "error")],
                         ["partial", DAYS[0], DAYS[2], "incomplete_session"])
        prices = self.scorer.call_args.args[1]
        self.assertTrue(all(list(m) == DAYS[:1] for m in prices.values()))
        self.client.get.return_value = response(packet(DAYS[:3]))
        ready = await self.poll(THIRD)
        self.assertEqual(ready["state"], "ready")
        broken = packet(DAYS[:4])
        broken["bars"].pop("SPY")
        self.client.get.return_value = response(broken)
        stale = await self.poll(FOURTH)
        self.assertEqual(stale["state"], "partial")
        self.assertEqual(stale["asof"], DAYS[2])
        self.assertEqual(stale["result"], ready["result"])
        self.assertEqual(self.scorer.call_count, 2)

    async def test_bad_bars_and_pagination_rejected_before_scoring(self):
        for change in [
            lambda x: x["bars"].update(UNKNOWN=[]),
            lambda x: x["bars"]["SPY"].reverse(),
            lambda x: x["bars"]["SPY"][1].update(t="2026-12-28T05:00:00Z"),
            lambda x: x["bars"]["SPY"][1].update(t="2026-12-30T05:00:00Z"),
            lambda x: x["bars"]["SPY"][1].update(t="2026-12-29T05:00:00"),
            lambda x: x["bars"]["SPY"][1].update(t="2026-12-29T06:00:00Z"),
            lambda x: x["bars"]["SPY"][0].update(o=float("nan")),
            lambda x: x["bars"]["SPY"][0].update(c=float("inf")),
            lambda x: x["bars"]["SPY"][0].update(l=101),
            lambda x: x["bars"]["SPY"][0].update(v=0),
            lambda x: x["bars"]["SPY"][0].update(o=True),
            lambda x: x["bars"]["SPY"][0].pop("o"),
            lambda x: x.update(next_page_token="next"),
        ]:
            with self.subTest(change=change):
                data = packet(DAYS[:2])
                change(data)
                self.client.get.return_value = response(data)
                state = await self.poll(SECOND, feed.PaperFeed(SPEC, self.scorer))
                self.assertEqual(state["state"], "unavailable")
                self.assertEqual(state["error"], "invalid_bars")
        self.scorer.assert_not_called()

    async def test_redaction_retry_limit_and_reset_next_session(self):
        self.client.get.side_effect = [RuntimeError("fake-secret"), response("fake-key", 403),
                                       response("fake-secret", 429), response(packet(DAYS[:2]))]
        for reason in ("fetch_failed", "access_denied", "rate_limited", "rate_limited"):
            state = await self.poll(FIRST)
            self.assertEqual(state["error"], reason)
            self.assertNotIn("fake", json.dumps(state))
        self.assertEqual(self.client.get.await_count, 3)
        self.assertEqual((await self.poll(SECOND))["state"], "ready")

    async def test_failed_scoring_never_leaks(self):
        self.scorer.side_effect = [ValueError("fake-secret"), {"equity": float("nan")}]
        self.client.get.return_value = response(packet(DAYS[:1]))
        for _ in range(2):
            status = await self.poll(FIRST)
            self.assertEqual(status["error"], "score_failed")
            self.assertIsNone(status["result"])
            self.assertNotIn("fake", json.dumps(status))

    async def test_loop_interval_and_cancellation(self):
        self.client.get.return_value = response(packet(DAYS[:1]))
        with patch.object(feed, "_now", return_value=datetime.fromisoformat(FIRST)), \
                patch.object(feed.asyncio, "sleep", side_effect=asyncio.CancelledError) as pause:
            with self.assertRaises(asyncio.CancelledError):
                await self.book.loop("fake-key", "fake-secret")
            pause.assert_awaited_once_with(1800)

    def test_spec_limits(self):
        for patch_data in [dict(names=NAMES[:-1]), dict(names=NAMES[:-1] + ["XY,SPY"]),
                           dict(sessions=DAYS[1:]), dict(warmup=feed._WARMUP[1:])]:
            with self.assertRaises(ValueError):
                feed.PaperFeed(dict(SPEC, **patch_data), self.scorer)
