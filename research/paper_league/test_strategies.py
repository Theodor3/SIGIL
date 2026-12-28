"""Synthetic price panels only. Run with unittest discovery or package import."""
from datetime import date, timedelta
import math
import statistics
import unittest

import numpy as np

if __package__:
    from . import strategies
else:
    import strategies


def fixture(n=160):
    dates = []
    day = date(2022, 1, 3)
    while len(dates) < n:
        if day.weekday() < 5:
            dates.append(day.isoformat())
        day += timedelta(days=1)
    names = sorted(strategies._roster(), reverse=True)
    rng = np.random.default_rng(547)
    px = 100 * np.cumprod(1 + rng.normal(0, 0.01, (n, 37)), axis=0)
    return dates, names, px


class Proposals(unittest.TestCase):
    def test_long_only_and_full_investment(self):
        dates, names, px = fixture(127)
        original = px.copy()
        result = strategies.propose(dates, names, px)
        self.assertEqual(set(result), {"momentum", "risk", "sector", "equal", "spy"})
        for arm, weights in result.items():
            self.assertEqual(len(weights), {"equal": 36, "spy": 1}.get(arm, 6))
            self.assertAlmostEqual(math.fsum(weights.values()), 1)
            self.assertTrue(all(v > 0 and math.isfinite(v) for v in weights.values()))
            if arm != "spy":
                self.assertNotIn("SPY", weights)
        self.assertEqual(result["spy"], {"SPY": 1.0})
        self.assertEqual(result["equal"], {s: 1/36 for s in names})
        np.testing.assert_array_equal(px, original)

    def test_known_leaders_and_excluded_recent_month(self):
        dates, names, px = fixture()
        picks = ["NVDA", "AMD", "MSFT", "INTC", "AAPL", "CRM"]
        leaders = ["V", "WMT", "OXY", "UNH", "DE"]
        px[-127, :] = 100
        px[-22, :] = 101
        for rank, ticker in enumerate(picks + leaders):
            px[-22, names.index(ticker)] = 120 - rank
        px[-21:, names.index("BA")] *= 1.75
        result = strategies.propose(dates, names, px)
        self.assertEqual(list(result["momentum"]), picks)
        self.assertEqual(list(result["risk"]), picks)
        self.assertEqual(result["sector"], {s: 1/6 for s in ["NVDA", *leaders]})

    def test_ties_ignore_input_order_and_spy(self):
        dates, names, px = fixture()
        px[-127, :] = 100
        px[-22, :] = 105
        px[-22, -1] = 200
        result = strategies.propose(dates, names, px)
        self.assertEqual(list(result["momentum"]), sorted(names)[:6])
        first = {"AAPL", "ABBV", "AMZN", "BA", "BAC", "COP"}
        self.assertEqual(set(result["sector"]), first)
        reordered = np.column_stack((px[:, :-1][:, ::-1], px[:, -1]))
        again = strategies.propose(dates, names[::-1], reordered)
        for arm, allocation in result.items():
            self.assertEqual(set(allocation), set(again[arm]))
            for name, weight in allocation.items():
                self.assertAlmostEqual(weight, again[arm][name])

    def test_risk_uses_63_simple_returns_including_decision_close(self):
        dates, names, px = fixture()
        px[-65, :] *= 1.6
        px[-1, :] *= np.linspace(1, 1.3, 37)
        result = strategies.propose(dates, names, px)
        inverse = {}
        for s in result["momentum"]:
            p = px[-64:, names.index(s)]
            inverse[s] = 1.0 / statistics.stdev(b/a - 1.0 for a, b in zip(p, p[1:]))
        for s, value in inverse.items():
            self.assertAlmostEqual(result["risk"][s], value / sum(inverse.values()))

    def test_only_available_history(self):
        dates, names, px = fixture()
        with self.assertRaisesRegex(ValueError, "127"):
            strategies.propose(dates[:126], names, px[:126])
        decision = 127
        before = strategies.propose(dates[:decision], names, px[:decision])
        px[decision:] = np.nan
        self.assertEqual(before, strategies.propose(dates[:decision], names, px[:decision]))
        with self.assertRaises(ValueError):
            strategies.propose(dates[:decision], names, px)

    def test_missing_stale_and_non_numeric_inputs(self):
        dates, names, px = fixture()
        for value in (0, -1, np.nan, np.inf):
            invalid = px.copy()
            invalid[-1, -1] = value
            with self.assertRaises(ValueError):
                strategies.propose(dates, names, invalid)
        for invalid in (px[:, :-1], px.astype(object), np.ma.array(px, mask=False)):
            with self.assertRaises(ValueError):
                strategies.propose(dates, names, invalid)
        for i in (0, -1):
            frozen = px.copy()
            frozen[-4:, i] = frozen[-1, i]
            with self.assertRaisesRegex(ValueError, "stale"):
                strategies.propose(dates, names, frozen)

    def test_calendar_and_roster(self):
        dates, names, px = fixture()
        for bogus in (dates[-2], "2022-01-09", "2022-04-31", "2028-01-03", dates[0]):
            with self.assertRaises(ValueError):
                strategies.propose([*dates[:-1], bogus], names, px)
        for wrong in (names[:-1], [*names[:-1], names[0]], [*names[:-1], "SPY"]):
            with self.assertRaises(ValueError):
                strategies.propose(dates, wrong, px)

    def test_zero_volatility(self):
        dates, names, px = fixture()
        px[-64:, 0] = np.exp2(np.arange(64))
        with self.assertRaisesRegex(ValueError, "volatility"):
            strategies.propose(dates, names, px)
