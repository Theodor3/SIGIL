"""Offline regression tests. No app, broker, settings or provider imports."""
import asyncio
from datetime import date
import unittest

from api.data.context import PipelineContext
from api.data.recommendations import comparable_ratings, recommendation_pair
from api.signals.analyst_revision import AnalystRevisionSignal
from api.signals.earnings_momentum import EarningsMomentumSignal

AS_OF = date(2026, 12, 15)


def row(period, buy=6, strong=2, hold=4, sell=0, low=0):
    return dict(symbol="TEST", period=period, buy=buy, strongBuy=strong,
                hold=hold, sell=sell, strongSell=low)


PREV = row("2026-11-01")
NOW = row("2026-12-01")


def results(pair, surprises=False):
    ctx = PipelineContext(as_of_date=AS_OF, universe=["TEST"], analyst_estimates={"TEST": pair})
    if surprises:
        ctx.earnings_history["TEST"] = [{"surprise_pct": 1}, {"surprise_pct": 2}]
    return [asyncio.run(signal.compute(ctx))[0] for signal in
            (AnalystRevisionSignal(), EarningsMomentumSignal())]


class Ratings(unittest.TestCase):
    def test_separate_comparison_from_legacy_fields(self):
        pair = recommendation_pair([PREV, NOW], "TEST")
        data = {"buy": 1, "prev_buy": 88, "comparable_ratings": pair}
        before = data.copy()
        self.assertEqual([r.metadata["revision_delta"] for r in results(data)], [0, 0])
        self.assertEqual(before, data)
        self.assertIsNone(comparable_ratings({**pair, "comparable_ratings": None}, AS_OF))

    def test_consumers_agree(self):
        for current, direction, delta in [
            (NOW, "flat", 0),
            (row(NOW["period"], strong=1, hold=5), "down", -1/12),
            (row(NOW["period"], buy=7, hold=3), "up", 1/12),
            (row(NOW["period"], buy=7, strong=3, hold=6), "down", 10/16 - 8/12),
            (row(NOW["period"], buy=12, strong=4, hold=8), "flat", 0),
        ]:
            with self.subTest(direction=direction, current=current):
                pair = recommendation_pair([PREV, current], "TEST")
                self.assertEqual(comparable_ratings(pair, AS_OF).direction, direction)
                revision, momentum = results(pair)
                self.assertEqual(revision.metadata["revision_delta"], round(delta, 3))
                self.assertEqual(momentum.metadata["revision_delta"], round(delta, 4))

    def test_prior_strong_sell(self):
        prior = {**PREV, "strongSell": 3}
        pair = recommendation_pair([NOW, prior], "TEST")
        self.assertAlmostEqual(comparable_ratings(pair, AS_OF).prior_share, 8/15)

    def test_latest_and_previous_distinct(self):
        self.assertEqual(recommendation_pair([NOW, PREV], "TEST"),
                         recommendation_pair([PREV, row("2026-10-01"), NOW, NOW], "TEST"))

    def test_conflicts_fail_closed(self):
        self.assertIsNone(recommendation_pair([NOW, PREV, {**NOW, "hold": 5}], "TEST"))

    def test_bad_counts_and_dates(self):
        for change in [{"buy": False}, {"strongSell": -1}, {"hold": "0"}, {"sell": None},
                       {"strongBuy": 2.1}, {"period": "bad"}, {"symbol": "OTHER"}]:
            self.assertIsNone(recommendation_pair([NOW, {**PREV, **change}], "TEST"))
        self.assertIsNone(recommendation_pair([NOW, NOW], "TEST"))

    def test_unknown_never_backfilled(self):
        pair = recommendation_pair([NOW, PREV], "TEST")
        for key in ["prev_strong_buy", "prev_strong_sell", "prev_period", "period"]:
            old = {k: v for k, v in pair.items() if k != key}
            self.assertIsNone(comparable_ratings(old, AS_OF))
            self.assertEqual([x.confidence for x in results(old)], [0.0, 0.0])
            self.assertEqual(results(old, True)[1].metadata["blend"], "surprise_only")

    def test_empty_and_future(self):
        empty = row(PREV["period"], 0, 0, 0)
        for rows in ([NOW, empty], [PREV, row("2026-12-17")]):
            self.assertIsNone(comparable_ratings(recommendation_pair(rows, "TEST"), AS_OF))
