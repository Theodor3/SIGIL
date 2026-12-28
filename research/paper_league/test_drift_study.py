"""Synthetic event-clock checks. No account, provider or service access."""
from copy import deepcopy
from datetime import date, timedelta
import unittest

from research.paper_league import drift_study as d


def series():
    days = []
    now = date(2021, 7, 1)
    while len(days)<135:
        if now.weekday()<5:
            days.append(now.isoformat())
        now += timedelta(days=1)
    bars = {ticker:{day:[100.,100.] for day in days} for ticker in (*d.NAMES,"SPY","USO")}
    dates = [("2018-11-02","2018-09-30"),("2019-05-03","2019-03-31"),
             ("2019-08-02","2019-06-30"),("2019-11-01","2019-09-30"),
             ("2020-05-01","2020-03-31"),("2020-08-03","2020-06-30"),
             ("2020-11-02","2020-09-30"),("2021-05-03","2021-03-31")]
    prior = [[day,period,"synthetic",0.] for day,period in dates]
    filed = 51
    packet = dict(asof=days[-1], rows={k:[] for k in d.NAMES})
    for ticker,score in (("COP",.1),("CVX",-.1)):
        packet["rows"][ticker]=deepcopy(prior)+[[days[filed],"2021-06-30","test",score]]
    bars["USO"][days[filed-1]][1] = 101.
    bars["USO"][days[filed]][1] = 50.
    for n in d.NAMES:
        bars[n][days[filed+7]][0] = 102.
    bars["COP"][days[filed+7]][0] = 106.
    bars["SPY"][days[filed+7]][0] = 103.
    return days, bars, packet, filed


class FilingDrift(unittest.TestCase):
    def test_alignment_and_entry(self):
        days,bars,eps,f=series()
        (a,b),_=d.events(bars,eps)
        self.assertEqual(a["oilThrough"],days[f-1])
        self.assertAlmostEqual(a["oilPp"],1.)
        self.assertTrue(a["aligned"])
        self.assertFalse(b["aligned"])
        self.assertEqual(a["decision"],days[f+1])
        self.assertEqual(a["entry"],days[f+2])
        self.assertEqual(a["exit"]["5"],days[f+7])
        self.assertAlmostEqual(a["spy"]["5"],3)
        self.assertAlmostEqual(a["peers"]["5"],4)
        self.assertAlmostEqual(b["spy"]["5"],1)
        self.assertAlmostEqual(b["peers"]["5"],1)
        self.assertEqual(a["score"],.5)
        self.assertEqual(b["score"],-.5)

    def test_spy_relative_and_prior_close_only(self):
        days,bars,eps,f=series()
        bars["SPY"][days[f-1]][1]=104.
        for day in days[f:]:
            bars["USO"][day][1]=999.
        (a,b),_=d.events(bars,eps)
        self.assertAlmostEqual(a["oilPp"],-3.)
        self.assertTrue(b["aligned"])
        self.assertFalse(a["aligned"])

    def test_later_filings_and_prices_cannot_change_short_window(self):
        days,bars,eps,f=series()
        base=d.events(bars,eps)[0]
        eps["rows"]["COP"].append([days[-3],"2021-09-30","later",-.8])
        for day in days[f+8:]:
            bars["SPY"][day][0] *= .75
        after=d.events(bars,eps)[0]
        self.assertEqual(after[0]["score"],base[0]["score"])
        self.assertEqual(after[0]["spy"]["5"],base[0]["spy"]["5"])
        self.assertNotEqual(after[0]["spy"]["21"],base[0]["spy"]["21"])

    def test_right_censoring_and_zero_direction(self):
        days,bars,eps,f=series()
        eps["rows"]["CVX"][-1][3]=0.
        shortened={s:{k:v for k,v in marks.items() if k<=days[f+7]}
                   for s,marks in bars.items()}
        rows,skip=d.events(shortened,eps)
        self.assertEqual(skip["neutral"],1)
        self.assertEqual(len(rows),1)
        self.assertIsNone(rows[0]["spy"]["21"])
        self.assertIsNone(rows[0]["exit"]["63"])
        self.assertAlmostEqual(rows[0]["spy"]["5"],3.)
        summary=d.summarize(rows,5)
        self.assertEqual(summary["opposed"]["n"],0)
        self.assertIsNone(summary["difference"]["mean"])
        self.assertEqual(summary["aligned"]["ci"],[None,None])

    def test_missing_marks_duplicate_reports(self):
        days,bars,eps,f=series()
        invalid=deepcopy(bars)
        del invalid["XOM"][days[f]]
        with self.assertRaises(ValueError):
            d.events(invalid,eps)
        eps["rows"]["COP"].append(eps["rows"]["COP"][-1])
        with self.assertRaises(ValueError):
            d.events(bars,eps)

    def test_shared_wave_and_tie(self):
        _,bars,eps,_=series()
        panel=d.evaluate(bars,eps)
        five=panel["summary"]["5"]
        self.assertEqual(five["n"],2)
        self.assertEqual(five["waves"],1)
        self.assertEqual(five["difference"]["pairedWaves"],1)
        self.assertAlmostEqual(five["difference"]["mean"],2.)
        self.assertAlmostEqual(five["difference"]["withinWave"],2.)
        self.assertEqual(panel["summary"]["21"]["opposed"]["continued"],0)
        self.assertEqual(panel["summary"]["21"]["opposed"]["reversed"],0)

    def test_disjoint_earlier_sample_excludes_straddling_windows(self):
        rows=d.events(*series()[1:3])[0]
        rows[0]["exit"]["5"]=d.SPLIT
        rows[1]["entry"]=d.SPLIT
        rows[1]["exit"]["5"]="2023-05-26"
        summary=d.summarize(rows,5)
        self.assertEqual(summary["earlyN"],0)
        self.assertEqual(summary["lateN"],1)
        self.assertEqual(summary["purged"],1)

    def test_earlier_unique_8k_cutoff_changes_label_not_entry(self):
        days,bars,eps,f=series()
        eps["rows"]["CVX"][-1][2]="no-match"
        eps["timing"]={
            "synthetic":[None,0,None,None],
            "test":[days[f]+"T16:00:00Z",1,"unique",days[f-2]+"T12:00:00Z"],
            "no-match":[days[f]+"T16:00:00Z",2,None,None]}
        bars["USO"][days[f-3]][1]=97.
        bars["USO"][days[f-2]][1]=120.
        result=d.timing(bars,eps)
        self.assertEqual(result["eligible"],1)
        self.assertEqual(result["excluded"]["notUnique"],1)
        five=result["summary"]["5"]
        self.assertEqual(five["switched"],1)
        self.assertAlmostEqual(five["original"]["aligned"]["mean"],3)
        self.assertAlmostEqual(five["earlier"]["opposed"]["mean"],3)
        eps["timing"]["test"][-1]=days[f]+"T17:00:00Z"
        with self.assertRaisesRegex(ValueError,"before the 10-Q"):
            d.timing(bars,eps)
