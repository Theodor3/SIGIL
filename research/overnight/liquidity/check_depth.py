"""Offline checks. No network, credentials or broker access."""
from decimal import Decimal as D
from depth import levels, summarize, sweep
import unittest


class DepthTests(unittest.TestCase):
    def test_partial_fill_has_no_whole_order_estimate(self):
        r = sweep([(D("94"), D("6.70"))], 10)
        self.assertEqual(r["filled"], 6.70)
        for key in ("worstCents", "averageCents", "impactCents"):
            self.assertIsNone(r[key])

    def test_fractional_and_multilevel(self):
        offers = [(D("94"), D("6.70")), (D("95"), D("122.09"))]
        self.assertEqual(sweep(offers, 10)["averageCents"], 94.33)
        self.assertEqual(sweep(offers, 100)["impactCents"], .933)
        self.assertEqual(sweep(offers, 100)["worstCents"], 95)

    def test_zero_side_is_missing(self):
        r = summarize(dict(event_ticker="test", ticker="test", floor_strike=4),
                      dict(yes_dollars=[], no_dollars=[]),
                      dict(receivedUtc="", httpDate="", sha256=""))
        self.assertIsNone(r["askCents"])
        self.assertIsNone(r["bidCents"])
        self.assertEqual(r["fills"][1]["filled"], 0)

    def test_bad_books_fail(self):
        for pairs in [[[".6", "10"], [".60", "1"]], [["NaN", "1"]], [[".3", "0"]], [[".5","-1"]]]:
            with self.assertRaises(ValueError):
                levels(pairs)
        with self.assertRaises(ValueError):
            summarize({}, dict(yes_dollars=[[".5", "1"]], no_dollars=[[".5", "2"]]), {})

    def test_reciprocal_offer_order(self):
        r = summarize(dict(event_ticker="test", ticker="test", floor_strike=4),
                      dict(yes_dollars=[[".03","33"]], no_dollars=[[".7","2"],[".9","8"]]),
                      dict(receivedUtc="", httpDate="", sha256=""))
        self.assertEqual(r["bidCents"], 3)
        self.assertEqual(r["askCents"], 10)
        self.assertEqual(r["fills"][0]["averageCents"], 14)


if __name__ == "__main__":
    unittest.main()
