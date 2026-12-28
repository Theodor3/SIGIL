"""Offline checks of state gates, constant shrinkage and common execution clocks."""
import json
import unittest

from research.paper_league import regime_replay as gates, reversal_replay as rr
from research.paper_league.test_expectations import panel


def state(high):
    return dict(vol=high, oil=not high, trend=high, corr=not high)


class RegimePlans(unittest.TestCase):
    def setUp(self):
        self.days = panel()[0]
        self.a, self.b = "2020-03-31", "2020-06-30"
        self.rows = [rr.Signal("COP", self.a, 80, 1, -1),
                     rr.Signal("CVX", self.a, 82, -1, 1),
                     rr.Signal("COP", self.b, 140, -1, -1)]
        self.states = {self.a:state(True), self.b:state(False)}

    def plans(self):
        return gates.plans(self.days, self.rows, 80, 180, self.states)

    def test_all_reviews_and_expiries_survive_filtering(self):
        plan, counts = self.plans()
        self.assertEqual(list(plan), [self.days[i] for i in (80, 82, 101, 103, 140, 161)])
        self.assertEqual(counts["vol_high"], dict(reports=2, waves=1, share=2/3))
        self.assertEqual(counts["vol_low"]["share"], 1/3)
        for i in (80, 82, 101, 103, 140, 161):
            book = plan[self.days[i]]
            self.assertEqual(book["vol_high"], book["always" if i < 140 else "equal"])
            self.assertEqual(book["vol_low"], book["equal" if i < 140 else "always"])
            self.assertEqual(book["vol_low"], book["oil_high"])
            self.assertEqual(book["trend_low"], book["corr_high"])
            for weights in book.values():
                self.assertAlmostEqual(sum(weights.values()), 1.)
                self.assertGreaterEqual(min(weights.values()), 0.)
        self.assertEqual(plan[self.days[101]]["vol_high"], rr.weights({"CVX":1}))
        self.assertEqual(plan[self.days[103]]["vol_high"], rr.weights({}))

    def test_static_control_scales_raw_scores_by_report_count(self):
        plan, _ = self.plans()
        for i, scores in ((80, {"COP":-2/3}), (82, {"COP":-2/3, "CVX":2/3}),
                          (140, {"COP":2/3})):
            actual = plan[self.days[i]]["vol_high_static"]
            for n, weight in rr.weights(scores).items():
                self.assertAlmostEqual(actual[n], weight)

    def test_future_state_can_only_change_earlier_hindsight_control(self):
        before = self.plans()[0][self.days[80]]
        self.states[self.b] = state(True)
        after = self.plans()[0][self.days[80]]
        self.assertNotEqual(before["vol_high_static"], after["vol_high_static"])
        for key in before:
            if not key.endswith("_static"):
                self.assertEqual(before[key], after[key])

    def test_missing_and_non_boolean_states_raise(self):
        for invalid in (None, {}, {"vol":True}, dict(state(True), corr=1),
                        dict(state(True), trend="down"), dict(state(True), oil=None)):
            self.states[self.a] = invalid
            with self.assertRaisesRegex(ValueError, self.a):
                self.plans()
        del self.states[self.a]
        with self.assertRaisesRegex(ValueError, self.a):
            self.plans()

    def test_overlapping_quarters_gate_the_individual_scores(self):
        self.rows[-1] = rr.Signal("SLB", self.b, 82, -1, 1)
        at = self.plans()[0][self.days[82]]
        self.assertEqual(at["vol_high"], rr.weights({"COP":-1, "CVX":1}))
        self.assertEqual(at["vol_low"], rr.weights({"SLB":1}))


class NetResults(unittest.TestCase):
    def setUp(self):
        days, self.eps, _, self.bars = panel()
        t = days.index("2021-04-29")
        self.bounds = (days[t+2], days[t+23])
        self.states = {"2021-03-31":state(True)}
        self.bars["COP"][days[t-1]][1] = 120.
        self.bars["COP"][days[t+1]][0] = 900.
        self.bars["COP"][days[t+23]][0] = 80.

    def test_clock_costs_and_unconditional_controls(self):
        original = rr.replay(self.bars, self.eps, self.bounds)
        result = gates.replay(self.bars, self.eps, self.bounds, self.states)
        json.dumps(result, allow_nan=False)
        for k in ("first", "last", "reviews", "reports", "waves"):
            self.assertEqual(result[k], original[k])
        for scenario, fee in (("base", 10), ("stress", 25)):
            books = result[scenario]
            self.assertEqual(books["bps"], fee)
            self.assertAlmostEqual(books["equal"]["equity"], 9600/(1+fee/10000))
            self.assertAlmostEqual(books["always"]["equity"], 9920/(1+fee/10000))
            self.assertAlmostEqual(books["always"]["cost"], 10000*fee/(10000+fee))
            for axis, high in self.states["2021-03-31"].items():
                sides = books["axes"][axis]
                on, off = (sides["high"], sides["low"]) if high else (sides["low"], sides["high"])
                self.assertEqual(on["gate"], books["always"])
                self.assertEqual(off["gate"], books["equal"])
                self.assertEqual(off["reports"], 0)
                self.assertEqual(on["vsStaticPp"], 0)
                self.assertEqual(off["vsStaticPp"], 0)
                self.assertAlmostEqual(on["vsEqualPp"], -off["vsAlwaysPp"])
                self.assertAlmostEqual(on["vsEqualPp"], original["gap" if fee == 10 else "stress"])
        for field in gates.FIELDS:
            self.assertEqual(result["base"]["always"][field], original["rows"]["reversal"][field])

    def test_no_match_no_replay(self):
        for timing in self.eps["timing"].values():
            timing[1] = 2
        with self.assertRaisesRegex(ValueError, "No matched disclosures"):
            gates.replay(self.bars, self.eps, self.bounds, self.states)

