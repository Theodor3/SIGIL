"""Synthetic state boundaries, matched-history controls, and dated snapshots."""
import unittest
from copy import deepcopy
from math import sin, cos
from statistics import stdev

from research.paper_league import regimes as rg
from research.paper_league.test_expectations import panel


def data():
    days, _, _, bars = panel()
    for k,name in enumerate(bars):
        for i,d in enumerate(days):
            bars[name][d] = [1, 100+i*.07+3*sin(i/7+k)+cos(i/11+k)]
    return days,bars


def wave(i, active, y):
    return dict(quarter="2020Q3" if i==3 else str(i), mean=y,
                states={"vol":active}, values={"vol":int(active)*100})


class Regimes(unittest.TestCase):
    def test_market_inputs_and_prefix_invariance(self):
        days,bars = data()
        d = days[310]
        actual = rg.context(bars, days, d)
        spy = [bars["SPY"][t][1] for t in days[:311]]
        moves = [b/a-1 for a,b in zip(spy,spy[1:])]
        v = 100*stdev(moves[-21:])/stdev(moves[-252:])
        self.assertAlmostEqual(actual["values"]["vol"],v)
        self.assertAlmostEqual(actual["values"]["trend"],100*(200*spy[-1]/sum(spy[-200:])-1))
        self.assertAlmostEqual(actual["values"]["oil"],100*(
            bars["USO"][d][1]/bars["USO"][days[247]][1]-spy[-1]/spy[-64]))
        self.assertTrue(all(type(x) is bool for x in actual["states"].values()))
        for n in bars:
            for day in days[311:]:
                bars[n][day] = [2000,8000]
        self.assertEqual(actual, rg.context(bars, days, d))
        self.assertEqual(actual, rg.context(bars, days[:311], d))

    def test_weekend_and_correlated_names(self):
        days,bars = data()
        for n in rg.drift.NAMES:
            bars[n] = deepcopy(bars["SPY"])
        ctx = rg.context(bars,days,"2021-03-27")
        self.assertEqual(ctx["through"], "2021-03-26")
        self.assertAlmostEqual(ctx["values"]["corr"],100)
        self.assertTrue(ctx["states"]["corr"])

    def test_incomplete_or_constant_market_is_not_calm(self):
        days,bars = data()
        with self.assertRaises(ValueError):
            rg.context(bars,days,days[251])
        for day in days:
            bars["SPY"][day] = [100,100]
        with self.assertRaises(ValueError):
            rg.context(bars,days,days[-1])

    def test_shift_and_interval_preserve_quarters(self):
        waves = [wave(i,i<6, 2 if i<6 else -1) for i in range(15)]
        a = rg.contrast(waves, "vol")
        self.assertEqual(a,rg.contrast(waves, "vol"))
        self.assertEqual(a["gap"],3)
        self.assertEqual(a["without2020Q3"],3)
        self.assertEqual(a["ci"],[3,3])
        self.assertEqual(a["omit"],[3,3])
        self.assertAlmostEqual(a["shiftP"],1/15)

    def test_minimum_counts_and_absent_state(self):
        w = [wave(i,i<4,i) for i in range(8)]
        a = rg.contrast(w,"vol")
        self.assertEqual(a["ci"],[None,None])
        self.assertIsNone(a["shiftP"])
        self.assertIsNone(rg.contrast(w[:4],"vol")["gap"])
        q = dict(mean=1,axes={"vol":a})
        self.assertIsNone(rg.mix(q,q,"vol")["adjusted"])

    def test_same_state_performance_removes_pure_mix_effect(self):
        def era(n):
            w = [wave(i,i<n,1 if i<n else 0) for i in range(20)]
            return dict(mean=n/20,axes={"vol":rg.contrast(w,"vol")})
        m = rg.mix(era(5),era(15),"vol")
        self.assertEqual(m,dict(raw=.5,adjusted=0.,highShare=.5))

    def test_dated_curve_agrees_with_snapshot_and_ignores_next_day(self):
        days,bars = data()
        earlier = rg.trail(bars,days[:-1],8)
        latest = rg.trail(bars,days,9)
        last = rg.market_conviction.snapshot(bars, days)["stocks"]
        for s in last:
            path = latest["stocks"][s["ticker"]]
            self.assertEqual(path[:-1],earlier["stocks"][s["ticker"]])
            self.assertAlmostEqual(path[-1][1], s["size"], places=5)
            self.assertEqual(path[-1][2:], [s["aligned"], int(s["strong"])])
        with self.assertRaises(ValueError):
            rg.trail(bars,days,len(days))
