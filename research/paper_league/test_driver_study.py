"""Network-free checks of the calendar, clustered comparison and diagnostics."""
from dataclasses import replace
from datetime import date, timedelta
from math import log
import unittest

from research.paper_league import driver_study as study


def history():
    rows = []
    for y in range(2012,2027):
        for q,mmdd in enumerate(("03-31","06-30","09-30")):
            end = f"{y}-{mmdd}"
            known = (date.fromisoformat(end)+timedelta(days=30)).isoformat()
            oil = (1 if (y+q)%2 else -1)*.2
            rows.append(study.Quarter(end,known,((y%3)/10,oil,.01),tuple([4*oil]*5)))
    return rows


def filings():
    mock = []
    for i,q in enumerate(history()[:12]):
        mock.append([q.available, q.end, str(i), (i-4)/10])
    return {"rows":{name:[r[:] for r in mock] for name in study.FIRMS},"asof":"2015-12-31"}


def marks(first, days=60):
    answer = {}
    d = date.fromisoformat(first)
    while len(answer)<days:
        if d.weekday()<5:
            answer[d.isoformat()]=10.
        d += timedelta(days=1)
    return answer


class DriverStudy(unittest.TestCase):
    def test_average_then_log_and_negative_oil(self):
        levels = marks("2020-04-01")
        levels["2020-04-20"]=-20.
        self.assertAlmostEqual(study.means(levels,True)[(2020,2)],9.5)
        with self.assertRaises(ValueError):
            study.means(levels)
        self.assertEqual(study.means(marks("2015-01-01",54)),{})
        self.assertEqual(study.means(marks("2015-01-01",55)),{(2015,1):10.})

    def test_uses_same_quarter_last_year_and_ignores_later_prices(self):
        x = {**marks("2014-07-01"),**marks("2015-07-01"),**marks("2015-10-01")}
        series={k:dict(x) for k in ("market","wti","henry")}
        for d in x:
            if d.startswith("2015"):
                series["wti"][d]=20. if d<"2015-10" else 2000.
        rows = study.observations(filings(),series)
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0].end,"2015-09-30")
        self.assertAlmostEqual(rows[0].x[1],log(2))
        self.assertEqual(study.observations(filings(),dict(series,wti=marks("2015-07-01"))),[])
        data = filings()
        data["rows"]["XOM"].pop()
        self.assertEqual(study.observations(data,series),[])

    def test_excludes_future_and_duplicate_reports(self):
        packet=filings()
        y=study.scores(packet["rows"],"2015-09-30")
        self.assertNotIn(("COP","2015-09-30"), y)
        self.assertNotIn(("COP","2014-06-30"), y)
        self.assertIn(("COP","2014-09-30"), y)
        packet["rows"]["COP"].append(packet["rows"]["COP"][-1])
        with self.assertRaises(ValueError):
            study.scores(packet["rows"],packet["asof"])

    def test_current_and_later_labels_cannot_change_current_forecast(self):
        rows=history()
        initial=study.roll(rows)
        rows[8]=replace(rows[8],y=(-.5,)*5)
        rows[9]=replace(rows[9],x=(1.e6,-.2,0.))
        self.assertEqual(initial[0][-1],study.roll(rows)[0][-1])
        rows[7]=replace(rows[7],available=rows[8].end)
        self.assertEqual(study.roll(rows)[0][0],rows[9].end)

    def test_equal_date_weights_and_no_duplicate_periods(self):
        rows=history()
        with self.assertRaises(ValueError):
            study.roll(rows[:8])
        with self.assertRaises(ValueError):
            study.roll(rows+[rows[-1]])
        output=study.roll(rows)
        stats=study.summary(rows)
        self.assertEqual(stats["observations"],5*len(output))
        self.assertEqual(stats["quarters"],len(output))
        self.assertEqual(stats["ci"],study.year_check(output))
        self.assertGreater(stats["improvement"],0.)
        self.assertAlmostEqual(stats["improvement"],stats["marketMae"]-stats["bothMae"])
        self.assertAlmostEqual(stats["signPct"],100.)
        self.assertEqual(study.year_check(output[:1]),None)

    def test_issuer_exclusion_and_credit_reconciliation(self):
        rows=history()
        changed=[replace(q,y=(*q.y[:-1],.91)) for q in rows]
        direct=study.FIRMS[:-1]
        self.assertEqual(study.roll(rows,direct,direct),study.roll(changed,direct,direct))
        result=study.sensitivity(changed)
        self.assertAlmostEqual(sum(result["credit"].values()),study.advantage(study.roll(changed)))
        self.assertEqual(sum(d["quarters"] for d in result["oilDirection"].values()),len(rows)-8)
