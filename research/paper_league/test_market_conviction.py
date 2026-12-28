"""Synthetic confidence, cutoff, receipt and calibration diagnostics."""
from copy import deepcopy
from math import sqrt
from statistics import stdev
import unittest

from research.paper_league import market_conviction as m
from research.paper_league.test_expectations import panel


def setup_fixture(up=12):
    days, archive, _, bars = panel()
    t = days.index("2021-04-29")
    stop = t-1
    start = stop-21
    old = [.004, -.004]*63
    returns = old + [.01]*up + [-.002]*(21-up)
    stock = bars["COP"]
    for i, step in enumerate(returns, start-126+1):
        stock[days[i]][1] = stock[days[i-1]][1]*(1+step)
    stock[days[t+23]][0] = 96.
    row = dict(ticker="COP", accession="COP", candidateAccession="itemCOP",
               candidate=days[t], filed=days[t], period="2021-03-31", wave="2021Q1",
               through=days[stop], start=days[start], decision=days[t+1],
               entry=days[t+2], exit=days[t+23])
    study = dict(version=m.anticipation.VERSION, filingDigest=m.run.digest(archive),
                 iex=dict(events=[row]),earlier=dict(events=[]))
    return bars, days, study, archive, stop


class TestMarketConviction(unittest.TestCase):
    def test_disjoint_scale_and_consistency_threshold(self):
        for up in (11, 12, 21):
            bars, days, _, _, t = setup_fixture(up)
            lead = m.features(bars, days, "COP", t)
            self.assertAlmostEqual(lead["movePp"], 100*(1.01**up*.998**(21-up) - 1))
            self.assertAlmostEqual(lead["typicalPp"], stdev([.4,-.4]*63)*sqrt(21))
            self.assertGreater(lead["size"], 1)
            self.assertEqual(lead["aligned"], up)
            self.assertEqual(lead["strong"], up >= 12)

    def test_consistency_alone_is_insufficient(self):
        bars, days, _, _, t = setup_fixture()
        for i in range(t-20,t+1):
            bars["COP"][days[i]][1] = bars["COP"][days[i-1]][1]*.9999
        lead = m.features(bars, days, "COP", t)
        self.assertLess(lead["movePp"], 0)
        self.assertEqual(lead["aligned"], 21)
        self.assertLess(lead["size"], 1)
        self.assertFalse(lead["strong"])

    def test_no_eps_or_future_leakage(self):
        bars, days, study, archive, t = setup_fixture()
        def collect():
            return m.collect(bars, days, study, archive)[0][0]
        original = collect()
        self.assertTrue(original["hit"])
        self.assertAlmostEqual(original["reversalPp"], 4)
        archive["rows"]["COP"][-1][3] = -.1
        study["filingDigest"] = m.run.digest(archive)
        for day in days[t+1:]:
            bars["COP"][day][1] = 500.
        bars["COP"][original["exit"]][0] = 112.
        changed = collect()
        self.assertFalse(changed["hit"])
        self.assertAlmostEqual(changed["reversalPp"], -12)
        for key in ("movePp","typicalPp","aligned","size","strong"):
            self.assertEqual(changed[key], original[key])

    def test_unpaired_snapshot_has_no_earnings_fields(self):
        bars, days, _, _, t = setup_fixture()
        snap = m.snapshot(bars, days[:t+1])
        self.assertEqual(snap["through"], days[t])
        self.assertEqual(len(snap["stocks"]), 5)
        for event in snap["stocks"]:
            self.assertEqual(set(event), {"ticker","aligned","strong","movePp","typicalPp","size"})

    def test_unknown_scale_and_bad_clocks_rejected(self):
        bars, days, study, archive, t = setup_fixture()
        with self.assertRaises(ValueError):
            m.features(bars,days,"COP",146)
        for key in ("entry","through","candidate","filed","exit"):
            altered = deepcopy(study)
            altered["iex"]["events"][0][key] = days[0]
            with self.assertRaises(ValueError):
                m.collect(bars, days, altered, archive)
        altered = deepcopy(study)
        altered["iex"]["events"] *= 2
        with self.assertRaises(ValueError):
            m.collect(bars, days, altered, archive)
        for day in days[:t-21+1]:
            bars["COP"][day][1] = 100.
        with self.assertRaises(ValueError):
            m.features(bars, days, "COP", t)

    def test_forecasts_ignore_current_wave_and_require_completed_history(self):
        rows, available = [], {}
        for y in range(2012,2023):
            quarter = f"{y}-03-31"
            available[quarter] = f"{y}-04-20"
            for move, strong, hit in [(1,True,True), (1,False,False), (-1,False,False)]:
                rows.append(dict(period=quarter,through=f"{y}-04-10",movePp=move,
                                 strong=strong,hit=hit))
        m.calibrate(rows,available)
        self.assertTrue(all(r["directionProb"] is None for r in rows[:24]))
        self.assertEqual(rows[24]["directionProb"], .5)
        self.assertAlmostEqual(rows[24]["convictionProb"], .9)
        self.assertAlmostEqual(rows[25]["convictionProb"], .1)
        self.assertAlmostEqual(rows[26]["directionProb"], .1)
        rows[24]["hit"] = False
        rows[25]["hit"] = True
        m.calibrate(rows,available)
        self.assertAlmostEqual(rows[25]["convictionProb"], .1)
        self.assertAlmostEqual(rows[28]["convictionProb"], 2/11)
        available["2019-03-31"] = "2020-03-31"
        m.calibrate(rows,available)
        self.assertIsNone(rows[24]["directionProb"])
        self.assertIsNone(rows[25]["convictionProb"])

    def test_block_contrasts_and_brier_pairing(self):
        rows = [dict(wave=str(i), strong=s, hit=s, reversalPp=i+(2 if s else 0),
                     directionProb=.5, convictionProb=.8 if s else .2)
                for i in range(8) for s in (True,False)]
        result = m.summary(rows)
        self.assertEqual(result["hitCI"], [100,100])
        self.assertEqual(result["reversalGapPp"], 2)
        self.assertEqual(result["reversalCI"], [2,2])
        self.assertAlmostEqual(result["calibration"]["gain"], .21)
        for x in result["calibration"]["ci"]:
            self.assertAlmostEqual(x,.21)
        sparse = m.summary(rows[::2])
        self.assertIsNone(sparse["hitGapPp"])
        self.assertEqual(sparse["hitCI"], [None,None])
        self.assertEqual(m.summary(rows[:8])["calibration"]["ci"], [None,None])
