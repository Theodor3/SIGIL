"""Paired historical controls, score timing and trade accounting."""
from copy import deepcopy
import unittest

from research.paper_league import price_filter as pf, reversal_replay as rr, earnings
from research.paper_league.test_expectations import panel


class ResidualBook(unittest.TestCase):
    def setUp(self):
        days, self.eps, _, self.bars = panel()
        self.t = days.index("2021-04-29")
        self.days = days[:self.t+2]
        self.key = "COP", "2021-03-31"
        self.pred = {self.key: (days[self.t-1], .5, dict(prices=.2,full=-.9))}

    def test_retains_unmatched_and_clips_before_decay(self):
        scores = {"COP":.5, "CVX":-.2, "X":.21}
        a, used = pf.adjust(self.days, self.eps, scores, "full", self.pred)
        self.assertEqual(used, {"COP"})
        self.assertEqual(a, dict(COP=1., CVX=-.2, X=.21))
        self.assertEqual(scores["COP"], .5)
        days = sorted(self.bars["COP"])[:self.t+12]
        raw = earnings.signal(days, ["COP"], None, {"earnings":self.eps})
        for model, expected in (("full",1.), ("prices",.3)):
            b, _ = pf.adjust(days, self.eps, raw, model, self.pred)
            self.assertAlmostEqual(b["COP"], expected*53/63)

    def test_no_entry_on_filing_day_or_without_active_eps(self):
        raw = earnings.signal(self.days[:-1], ["COP"], None, {"earnings":self.eps})
        self.assertEqual(raw, {})
        self.assertEqual(pf.adjust(self.days, self.eps, {}, "full", self.pred), ({}, set()))
        self.assertEqual(pf.adjust(self.days, self.eps, {"COP":.5}, "full", {}),
                         ({"COP":.5}, set()))

    def test_invalid_forecast_clock_or_score_fails(self):
        for date, score, x in (("2021-04-29",.5,1), ("2021-03-29",.5,1),
                               ("2021-04-21",-.5,1), ("2021-04-21",.5,float("nan"))):
            with self.assertRaises(ValueError):
                pf.adjust(self.days, self.eps, {"COP":.5}, "full",
                          {self.key:(date,score,{"full":x})})

    def test_panel_change_rejected_before_scoring(self):
        with self.assertRaisesRegex(ValueError, "original contest"):
            pf.replay({}, {"history":{"panelDigest":"changed"}}, {}, {}, {}, {})


class Reversal(unittest.TestCase):
    def setUp(self):
        self.days, self.eps, _, self.bars = panel()
        self.t = self.days.index("2021-04-29")
        self.bars["COP"][self.days[self.t-1]][1] = 120.
        self.bars["COP"][self.days[self.t+23]][0] = 80.

    def plans(self):
        rows = rr.signals(self.bars, self.days, self.eps, self.t, self.t+30)
        return rr.instructions(self.days, rows, self.t+1, self.t+30)

    def test_clocks_and_expiry(self):
        plan = self.plans()
        self.assertEqual(list(plan), [self.days[self.t+1], self.days[self.t+22]])
        current, expired = plan.values()
        for key in ("eps","reversal","momentum","equal"):
            self.assertAlmostEqual(sum(current[key].values()),1.)
            self.assertGreaterEqual(min(current[key].values()),0.)
            self.assertEqual(expired[key],current["equal"])
        self.assertLess(current["reversal"]["COP"], .20)
        self.assertGreater(current["momentum"]["COP"], .20)

    def test_price_only_independent_of_eps_and_later_marks(self):
        plan = deepcopy(self.plans())
        self.eps["rows"]["COP"][-1][3] = -.1
        for day in self.days[self.t:]:
            self.bars["COP"][day] = [14.,18.]
            self.bars["USO"][day] = [43.,90.]
        later = self.plans()
        first = self.days[self.t+1]
        self.assertNotEqual(plan[first]["eps"],later[first]["eps"])
        self.assertEqual(plan[first]["reversal"],later[first]["reversal"])

    def test_ambiguous_filing_omitted_before_centering(self):
        self.eps["timing"]["COP"][1] = 2
        t = self.t
        rows = rr.signals(self.bars, self.days, self.eps, t, t+30)
        self.assertNotIn("COP", {r.ticker for r in rows})
        # The other four trailed COP. They still receive positive reversal scores.
        expected = rr.weights({n:1 for n in rr.NAMES if n not in ("SPY","COP")})
        self.assertEqual(self.plans()[self.days[t+1]]["reversal"], expected)

    def test_net_marks_and_no_final_sale(self):
        out = rr.replay(self.bars, self.eps, (self.days[self.t+2], self.days[self.t+23]))
        self.assertEqual((out["reports"],out["waves"],out["reviews"]), (5,1,1))
        self.assertGreater(out["gap"],0)
        self.assertAlmostEqual(out["omission"]["2021-03-31"], 0.)
        self.assertAlmostEqual(out["rows"]["equal"]["equity"], 9600/1.001)
        self.assertEqual(out["rows"]["equal"]["trades"],5)
        self.assertAlmostEqual(out["curves"]["equal"][-1],9600/1.001,places=4)
        self.assertEqual(out["dates"][-1],self.days[self.t+23])
