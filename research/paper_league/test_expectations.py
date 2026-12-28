"""Calendar, information-set and matched-sample checks with synthetic fixtures."""
from dataclasses import replace
from datetime import date, timedelta
from math import log
import unittest

from research.paper_league import expectations as ex


def panel():
    day = date(2020, 1, 1)
    days = []
    while day <= date(2021, 7, 1):
        if day.weekday() < 5:
            days.append(day.isoformat())
        day += timedelta(days=1)
    bars = {name: {d: [100., 100.] for d in days}
            for name in (*ex.driver.FIRMS, "SPY", "USO")}
    spot = {name: {d: 20. if d.startswith("2020") else 40. for d in days}
            for name in ("wti", "henry")}
    eps = dict(version=ex.earnings.VERSION, asof=days[-1], rows={}, timing={})
    for n in ex.driver.FIRMS:
        past = []
        for year in range(2018, 2021):
            for suffix in ("03-31", "06-30", "09-30"):
                end = f"{year}-{suffix}"
                filed = date.fromisoformat(end)+timedelta(days=30)
                past.append([filed.isoformat(), end, n+end, 0])
        eps["rows"][n] = past + [["2021-04-29", "2021-03-31", n, .1]]
        eps["timing"][n] = ["2021-04-29T16:00:00Z", 1, "item"+n, "2021-04-29T12:00:00Z"]
    return days, eps, spot, bars


def waves():
    return [ex.Report(str(y)+"-03-31", n, str(y)+"-04-28", str(y)+"-05-01",
                      (.1, -.1, .2, -.2, .3, -.3, i/10, .1), i/20-.2, 1.)
            for i, y in enumerate(range(2012, 2026)) for n in ("COP", "CVX")]


class Expectations(unittest.TestCase):
    def test_earlier_close_and_later_open(self):
        days, eps, spot, bars = panel()
        t = days.index("2021-04-29")
        bars["COP"][days[t-1]][1] = 111.
        bars["COP"][days[t]][1] = 500.
        bars["COP"][days[t+1]][0] = 700.
        bars["COP"][days[t+2]][0] = 200.
        bars["COP"][days[t+23]][0] = 210.
        bars["XOM"][days[t+23]][0] = 104.
        rows, skipped = ex.rows(eps, spot, bars)
        self.assertEqual((len(rows), skipped), (5, {}))
        cop = next(r for r in rows if r.ticker == "COP")
        self.assertEqual(cop.through, days[t-1])
        self.assertAlmostEqual(cop.x[3], .11)
        self.assertEqual(cop.x[6:], (log(2), log(2)))
        self.assertAlmostEqual(cop.peer_pp, 4.)
        self.assertEqual(cop.score, .5)
        # Neither later close revisions nor a later commodity observation
        # can alter an earlier price feature.
        bars["COP"][days[t]][1] = 22.
        spot["wti"]["2021-04-01"] = 2.
        self.assertEqual(ex.rows(eps, spot, bars)[0], rows)
        earlier = ex.rows(eps, spot, bars, embargo=5)[0][0]
        self.assertEqual(earlier.through, days[t-6])
        self.assertAlmostEqual(earlier.x[3], 0.)
        self.assertEqual(earlier.peer_pp, cop.peer_pp)

    def test_elapsed_lag_new_york_and_acceptance_order(self):
        days, eps, spot, bars = panel()
        eps["timing"]["COP"][3] = "2021-04-15T12:00:00Z"  # cutoff 14 days later
        eps["timing"]["CVX"][3] = "2021-04-14T12:00:00Z"
        eps["timing"]["OXY"][3] = "2021-04-29T01:30:00Z"  # April 28 NY
        eps["timing"]["XOM"][1:] = [2, None, None]
        rows, skipped = ex.rows(eps, spot, bars)
        self.assertEqual(skipped, {"lag": 1, "notUnique": 1})
        self.assertEqual({r.ticker: r.through for r in rows},
                         {"COP": "2021-04-14", "OXY": "2021-04-27", "SLB": "2021-04-28"})
        with self.assertRaises(ValueError):
            ex.rows(eps, spot, bars, embargo=-1)
        eps["timing"]["SLB"][3] = eps["timing"]["SLB"][0]
        with self.assertRaisesRegex(ValueError, "earlier"):
            ex.rows(eps, spot, bars)
        eps["timing"]["SLB"][1] = True
        with self.assertRaisesRegex(ValueError, "count"):
            ex.rows(eps, spot, bars)
        eps["version"] = "other"
        with self.assertRaisesRegex(ValueError, "archive"):
            ex.rows(eps, spot, bars)

    def test_unmatched_company_still_delays_wave_and_late_exits_are_censored(self):
        _, eps, spot, bars = panel()
        eps["timing"]["XOM"][1:] = [0, None, None]
        eps["rows"]["XOM"][-1][0] = "2021-05-28"
        short = {n: {d: v for d, v in b.items() if d <= "2021-05-28"} for n, b in bars.items()}
        rows, _ = ex.rows(eps, spot, short)
        self.assertEqual(len(rows), 4)
        self.assertEqual({r.available for r in rows}, {"2021-05-28"})
        self.assertEqual({r.peer_pp for r in rows}, {None})
        del short["COP"]["2021-05-12"]
        with self.assertRaisesRegex(ValueError, "calendar"):
            ex.rows(eps, spot, short)

    def test_training_requires_completed_prior_waves_and_no_current_labels(self):
        reports = waves()
        with self.assertRaisesRegex(ValueError, "eight prior"):
            ex.forecast(reports[:16])
        baseline = ex.forecast(reports)
        self.assertEqual(len(baseline), 12)
        shocked = [replace(r, peer_pp=999.) for r in reports]
        shocked[16] = replace(shocked[16], score=-1.)
        shocked[18] = replace(shocked[18], x=(1.e6,)*8)
        self.assertEqual([p for _, p in baseline[:2]], [p for _, p in ex.forecast(shocked)[:2]])
        self.assertEqual(ex.forecast(reports[:18]), baseline[:2])
        delayed = [replace(r, available=reports[16].end) if r.end==reports[14].end else r
                   for r in reports]
        self.assertEqual(ex.forecast(delayed)[0][0].end, reports[18].end)
        for bad in (reports+[reports[0]], [replace(reports[0], available="2014-01-01"), *reports[1:]]):
            with self.assertRaises(ValueError):
                ex.forecast(bad)

    def test_commodity_changes_only_the_full_forecast(self):
        reports = waves()
        p = ex.forecast(reports)[0][1]
        reports[16] = replace(reports[16], x=(*reports[16].x[:6], -.4, .1))
        q = ex.forecast(reports)[0][1]
        self.assertEqual((p["market"], p["prices"]), (q["market"], q["prices"]))
        self.assertNotEqual(p["full"], q["full"])

    def test_matched_signs_zero_residual_and_cluster_floor(self):
        r = replace(waves()[0], score=.2)
        p = dict(full=.3, prices=.1)
        data = [(r, p), (replace(r, peer_pp=-2.), dict(p, full=.2)),
                (replace(r, peer_pp=None), p), (replace(r, score=0.), p)]
        result = ex.drift(data)
        self.assertEqual((result["n"], result["switched"], result["neutral"]), (2, 1, 1))
        self.assertEqual((result["rawHits"], result["residualHits"]), (1, 0))
        self.assertAlmostEqual(result["rawPp"], -.5)
        self.assertAlmostEqual(result["residualPp"], -.5)
        self.assertAlmostEqual(result["gainPp"], 0.)
        self.assertIsNone(result["ci"])
        self.assertIsNone(ex.drift(data[2:]))
        self.assertIsNone(ex.interval([("2019", 3.)]*50))
        self.assertEqual(ex.interval([(str(y), 1.) for y in range(2015, 2020)]), [1., 1.])
