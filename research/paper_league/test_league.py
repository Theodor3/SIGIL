"""Synthetic portfolios only."""
from copy import deepcopy
from datetime import date, timedelta
import json
import unittest

import numpy as np

if __package__:
    from . import league
else:
    import league


NAMES = ["AAA", "BBB", "SPY"]
DAYS = ["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"]


def sim(prices, targets, **kwargs):
    instructions = {DAYS[i]: {"paper": w} for i, w in enumerate(targets) if w is not None}
    instructions.setdefault(DAYS[0], {"paper": {}})["spy"] = {"SPY": 1}
    return league.run(DAYS[:len(prices)], NAMES, np.array(prices), instructions, **kwargs)


def paper(out):
    return next(r for r in out["standings"] if r["strategy"] == "paper")


def ledger(out):
    return [r for r in out["ledger"] if r["strategy"] == "paper"]


class Replay(unittest.TestCase):
    def test_next_open_no_gap_capture_and_pending(self):
        prices = [[5, 7, 5], [100, 100, 40], [120, 20, 50]]
        result = sim(prices, [{"AAA": 1}, None, {"BBB": 1}], bps=0)
        self.assertEqual(result["curves"]["paper"], [10000, 10000, 12000])
        self.assertEqual(result["curves"]["spy"], [10000, 10000, 12500])
        self.assertEqual(result["pending"], {"paper": {"BBB": 1}})
        self.assertEqual(len(ledger(result)), 1)
        buy = ledger(result)[0]
        self.assertEqual((buy["decisionDate"], buy["date"]), tuple(DAYS[:2]))
        self.assertEqual(result["positions"]["paper"][0]["ticker"], "AAA")
        self.assertAlmostEqual(paper(result)["vsSpyPp"], -5.)
        self.assertAlmostEqual(paper(result)["missedUpsidePp"], 5.)
        self.assertAlmostEqual(paper(result)["unrealized"], 2000.)
        self.assertEqual(paper(result)["realized"], 0.)

    def test_two_sided_cost_and_full_switch(self):
        result = sim([[100]*3]*4, [{"AAA": 1}, {"BBB": 1}, {}], bps=100)
        first = 10000 / 1.01
        second = first * .99 / 1.01
        end = second * .99
        np.testing.assert_allclose(result["curves"]["paper"], [10000, first, second, end])
        trades = ledger(result)
        self.assertEqual([r["reason"] for r in trades], ["OPEN", "EXIT", "OPEN", "EXIT"])
        np.testing.assert_allclose([r["notional"] for r in trades], [first, first, second, second])
        self.assertAlmostEqual(paper(result)["cost"], 10000 - end)
        self.assertAlmostEqual(paper(result)["realized"], end - 10000)
        self.assertAlmostEqual(paper(result)["cash"], end)
        self.assertEqual(result["positions"]["paper"], [])
        self.assertTrue(all(r["cashAfter"] >= 0 for r in trades))

    def test_omitted_holds_units_but_repeat_target_rebalances_drift(self):
        prices = [[100]*3, [100]*3, [200, 100, 100], [50, 100, 100]]
        half = {"AAA": .5, "BBB": .5}
        held = sim(prices, [half], bps=0)
        rebalanced = sim(prices, [half, half], bps=0)
        self.assertEqual(len(ledger(held)), 2)
        self.assertAlmostEqual(paper(held)["equity"], 7500)
        self.assertAlmostEqual(paper(held)["maxDrawdownPct"], 50)
        self.assertAlmostEqual(paper(rebalanced)["equity"], 9375)
        self.assertAlmostEqual(paper(rebalanced)["turnoverPct"], 100+100/3)
        self.assertAlmostEqual(paper(rebalanced)["realized"], 1250)
        self.assertAlmostEqual(paper(rebalanced)["unrealized"], -1875)
        self.assertAlmostEqual(ledger(rebalanced)[-2]["basisAfter"], 3750)
        self.assertEqual(ledger(rebalanced)[-1]["reason"], "ADD")

    def test_fractional_cash_and_omissions(self):
        result = sim([[10]*3, [30, 10, 100], [30, 12, 80]], [{"AAA": .25}], bps=0)
        self.assertAlmostEqual(ledger(result)[0]["units"], 2500/30)
        self.assertAlmostEqual(paper(result)["cash"], 7500)
        self.assertAlmostEqual(paper(result)["avgExposurePct"], 25)
        self.assertAlmostEqual(paper(result)["downsideSavedPp"], 20)
        last = [r for r in result["intervals"] if r["strategy"] == "paper"][-1]
        self.assertEqual(last["bestOmittedTicker"], "BBB")
        self.assertAlmostEqual(last["bestOmittedPct"], 20)
        self.assertEqual(last["missedVsSpyPp"], 0.)

    def test_same_target_no_drift_no_trade(self):
        out = sim([[45, 70, 20]]*5, [{"AAA": .7, "BBB": .3}]*4)
        self.assertEqual(len(ledger(out)), 2)
        self.assertAlmostEqual(paper(out)["equity"], 10000/1.001)
        self.assertAlmostEqual(paper(out)["unrealized"], -paper(out)["cost"])

    def test_benchmark_upside_and_downside_bounded_by_actual_moves(self):
        result = sim([[100]*3, [100]*3, [120, 100, 80], [90, 100, 100]], [{"AAA": 1}], bps=0)
        self.assertAlmostEqual(paper(result)["downsideSavedPp"], 20.)
        self.assertAlmostEqual(paper(result)["missedUpsidePp"], 25.)
        self.assertAlmostEqual([r for r in result["intervals"] if r["strategy"] == "paper"][-1]["missedVsSpyPp"], 50.)

    def test_single_date_pending_only(self):
        out = sim([[1, 1, 1]], [{"AAA": 1}])
        self.assertEqual(out["ledger"], [])
        self.assertEqual(out["curves"]["paper"], [10000])
        self.assertEqual(len(out["pending"]), 2)
        self.assertEqual(out["intervals"], [])

    def test_strategy_isolation_and_independent_cash_book(self):
        rng = np.random.default_rng(540)
        dates = [(date(2023, 1, 1)+timedelta(days=i)).isoformat() for i in range(100)]
        names = [f"T{i}" for i in range(36)]+["SPY"]
        prices = 50 * np.exp(np.cumsum(rng.normal(size=(100, 37))*.02, axis=0))
        choices = {d: {"s": dict(zip(names[:-1], rng.dirichlet(np.ones(37))[:-1]))} for d in dates}
        choices[dates[0]]["spy"] = {"SPY": 1}
        old = deepcopy(choices)
        out = league.run(dates, names, prices, choices)
        self.assertEqual(old, choices)
        json.dumps(out, allow_nan=False)
        cash, units = 10000., np.zeros(37)
        for i, d in enumerate(dates):
            for tr in [r for r in out["ledger"] if r["strategy"] == "s" and r["date"] == d]:
                k = names.index(tr["ticker"])
                delta = tr["units"] * (1 if tr["side"] == "BUY" else -1)
                units[k] += delta
                cash -= delta * prices[i, k] + abs(delta * prices[i, k]) * .001
                self.assertAlmostEqual(cash, tr["cashAfter"], places=7)
                self.assertGreaterEqual(cash, -1e-7)
                self.assertGreaterEqual(units[k], -1e-8)
            self.assertAlmostEqual(out["curves"]["s"][i], cash + units @ prices[i], places=7)
        altered = deepcopy(choices)
        for d in dates[2:]:
            altered[d]["s"] = {}
        changed = league.run(dates, names, prices, altered)
        self.assertEqual(changed["curves"]["spy"], out["curves"]["spy"])
        self.assertEqual(changed["curves"]["s"][:3], out["curves"]["s"][:3])

    def test_reject_bad_inputs_even_if_pending(self):
        for bad in [{"ZZ": 0}, {"AAA": 1.1}, {"AAA": -.1}, {"AAA": .6, "BBB": .6},
                    {"AAA": float("nan")}, {"BBB": True}, {"AAA": "0.2"}]:
            with self.assertRaises(ValueError):
                sim([[1]*3]*2, [{}, bad])
        for invalid in [0, -1, np.nan, np.inf]:
            with self.assertRaises(ValueError):
                sim([[invalid, 1, 1]], [{}])
        for bps in [-1, 10000, np.nan]:
            with self.assertRaises(ValueError):
                sim([[1]*3], [{}], bps=bps)
        for d, target in [(DAYS[1], {"spy": {}}), ("1999-01-01", {}), (DAYS[1], {"late": {}})]:
            with self.assertRaises(ValueError):
                league.run(DAYS[:2], NAMES, np.ones((2, 3)), {DAYS[0]: {"spy": {"SPY": 1}}, d: target})
        for dates in [DAYS[::-1], DAYS[:1] * 2, ["not-a-date"]]:
            with self.assertRaises(ValueError):
                league.run(dates, NAMES, np.ones((len(dates), 3)), {})


if __name__ == "__main__":
    unittest.main()
