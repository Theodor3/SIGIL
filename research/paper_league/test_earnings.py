"""Offline checks for stock splits, event timing, coverage and negative earnings."""
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import unittest

from research.paper_league import earnings as model
from research.paper_league.earnings_build import pairs

ROOT = Path(__file__).resolve().parents[2]


def filing(value, prior):
    base = dict(accn="0000001234-26-000001", form="10-Q", fp="Q2", filed="2026-07-31")
    return [dict(base, start="2026-04-01", end="2026-06-30", val=value),
            dict(base, start="2025-04-01", end="2025-06-30", val=prior)]


def extract(rows, cutoff="2026-12-24"):
    return list(pairs(rows, cutoff))


class Filings(unittest.TestCase):
    def test_split_invariance_and_losses(self):
        self.assertEqual(extract(filing(.6, .4)), extract(filing(6, 4)))
        self.assertEqual(extract(filing(-.4, -.6))[0][3], .2)
        self.assertEqual(extract(filing(.01, -.01))[0][3], 1.)
        self.assertEqual(extract(filing(0., 0.)), [])

    def test_require_two_quarters_from_one_accession(self):
        now, old = filing(3, 1)
        self.assertFalse(extract([now, dict(old, accn="0000001234-25-000001")]))
        self.assertFalse(extract([now, dict(old, start="2025-01-01")]))
        self.assertFalse(extract([now, dict(old, form="10-K")]))
        self.assertFalse(extract([now, dict(old, fp="Q1")]))
        self.assertFalse(extract([now, old, dict(old, val=0)]))
        self.assertEqual(extract([now, old, dict(now, start="2026-01-01", val=9)]),
                         [["2026-07-31", "2026-06-30", now["accn"], .5]])

    def test_date_cutoff_first_accession_only_no_later_repairs(self):
        rows = filing(3., 1.)
        later = [dict(r, accn="0000001234-26-000002", filed="2026-08-04") for r in filing(1., 7.)]
        self.assertEqual(extract(later+rows), extract(rows))
        self.assertEqual(extract([rows[0]]+later), [])
        self.assertEqual(extract(rows, "2026-07-30"), [])
        self.assertFalse(extract([dict(r, form="10-Q/A") for r in later]))
        with self.assertRaises(ValueError):
            extract(rows+[dict(r, filed="2026-07-31") for r in later])

    def test_reject_bad_facts(self):
        for value in (float("nan"), float("inf"), True, "1.0"):
            with self.assertRaises(ValueError):
                extract(filing(value, 1))
        with self.assertRaises(ValueError):
            extract(filing(3, 1) + [filing(3, 1)[0]])


class Earnings(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((ROOT/"api"/"league_earnings.json").read_bytes())
        self.context = {"earnings": self.data}
        spec = json.loads((ROOT/"api"/"paper_round.json").read_bytes())
        self.names = spec["names"][:-1]
        self.days = spec["warmup"]

    def test_exact_snapshot(self):
        blob = (ROOT/"api"/"league_earnings.json").read_bytes().replace(b"\r\n", b"\n")
        self.assertEqual(sha256(blob).hexdigest(),
                         "80664b36893a58fceeacb688e51fa22232448076b2ca36a7a8bdba4e23750706")
        rows = self.data["rows"]
        self.assertEqual(set(rows), set(self.names))
        self.assertEqual(rows["V"], [])
        self.assertEqual(sum(map(len, rows.values())), 840)
        self.assertEqual(sum(1 for series in rows.values() for event in series[8:]
                             if "2023-05-19" <= event[0] < "2026-12-21"), 386)
        self.assertEqual(rows["XOM"][-3][2], "0000034088-26-000067")
        self.assertEqual(rows["XOM"][-1][2], "0002115436-26-000020")
        for series in rows.values():
            self.assertEqual([r[0] for r in series], sorted(set(r[0] for r in series)))
            self.assertTrue(all(r[1] < r[0] <= "2026-12-24" for r in series))

    def test_robust_deviation_and_limits(self):
        self.assertAlmostEqual(model.unexpected([.18]*8, .28), .5)
        self.assertAlmostEqual(model.unexpected([.18]*7 + [-1], .28), .5)
        self.assertAlmostEqual(model.unexpected([.4]*4 + [-.4]*4, -.2), -.2/(.8*1.4826))
        self.assertEqual(model.unexpected([0]*8, 1), 1.)
        with self.assertRaises(ValueError):
            model.unexpected([0]*8, float("nan"))

    def test_only_prior_filings_including_same_session_exclusion(self):
        def run(until):
            return model.signal([d for d in self.days if d <= until], ["ORCL"], None, self.context)
        # Dec 15 filing. No same-day decision, unrelated future mutation has no effect.
        previous = run("2026-12-15")
        self.assertEqual(previous, {})
        self.assertEqual(run("2026-12-16"), {"ORCL": -1.})
        self.data["rows"]["ORCL"][-1][3] = 1.
        self.assertEqual(run("2026-12-15"), previous)
        self.assertEqual(run("2026-12-16"), {"ORCL": 1.})
        self.data["asof"] = "2026-12-14"
        self.assertEqual(run("2026-12-16"), {})

    def test_decay_counts_observed_sessions_and_expires(self):
        start = date.fromisoformat(self.data["rows"]["ORCL"][-1][0])
        days = [(start + timedelta(days=i)).isoformat() for i in range(100)
                if (start+timedelta(days=i)).weekday() < 5]
        def run(n):
            return model.signal(days[:n+1], ["ORCL"], None, self.context)
        self.assertAlmostEqual(run(1)["ORCL"], -1)
        self.assertAlmostEqual(run(63)["ORCL"], -1/63)
        self.assertEqual(run(64), {})

    def test_cutoff_coverage_missing_history_and_duplicate_dates(self):
        scores = model.signal(self.days, self.names, None, self.context)
        self.assertEqual(len(scores), 32)
        self.assertEqual(sum(v>0 for v in scores.values()), 18)
        self.assertEqual(set(self.names)-set(scores), {"AAPL", "V", "DE", "AVGO"})
        self.assertIn("32/36", model.explain(self.days, self.names, None, self.context))
        self.assertFalse(model.signal(self.days, self.names, None, {}))
        with self.assertRaises(ValueError):
            model.signal(self.days+self.days[-1:], self.names, None, self.context)
        self.data["rows"]["ORCL"] = self.data["rows"]["ORCL"][-8:]
        self.assertFalse(model.signal(self.days, ["ORCL"], None, self.context))


if __name__ == "__main__":
    unittest.main()
