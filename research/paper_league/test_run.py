"""Checks for the blind round and the retrospective comparison, no external calls."""
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from research.paper_league import run, strategies


class Round(unittest.TestCase):
    def setUp(self):
        days = [date(2025, 1, 6) + timedelta(days=i) for i in range(275)]
        self.days = [d.isoformat() for d in days if d.weekday() < 5]
        self.names = sorted(strategies._roster()) + ["SPY"]
        prices = 100*np.cumprod(1+np.random.default_rng(13).normal(
            0, .01, size=(len(self.days),37)), axis=0)
        self.closes = {d:dict(zip(self.names,p)) for d,p in zip(self.days,prices)}
        self.config = dict(feed="iex", adjustment="all")
        self.source = dict(**self.config, sessions=self.days[127:149],
                           closes={d:self.closes[d] for d in self.days[:127]})
        self.now = datetime.fromisoformat(self.days[127]+"T10:00:00+00:00")
        self.done = self.now + timedelta(days=60)
        self.seal = run.freeze(self.source, self.now)
        self.marks = dict(**self.config, opens={d:self.closes[d] for d in self.source["sessions"]})

    def score(self, marks=None):
        return run.grade(self.seal, marks or self.marks, self.seal["digest"], self.done)

    def test_forward_independent_formula_and_counts(self):
        result = self.score()
        self.assertEqual(result["status"], "complete")
        self.assertEqual(len(result["ledger"]), 55)
        for row in result["standings"]:
            exposure = self.seal["weights"][row["strategy"]]
            start, end = [self.closes[d] for d in [self.days[127],self.days[148]]]
            final = 10000/1.001*sum(w*end[t]/start[t] for t,w in exposure.items())
            self.assertAlmostEqual(row["equity"], final, places=7)
        self.assertEqual(result, self.score())

    def test_incomplete_is_unranked_as_final(self):
        partial = dict(**self.config, opens={self.days[127]:self.closes[self.days[127]]})
        self.assertEqual(self.score(partial)["status"], "partial")
        with self.assertRaises(ValueError):
            run.grade(self.seal, partial, self.seal["digest"], self.now)

    def test_bad_panel(self):
        for change in [lambda m:m["opens"].pop(self.days[129]),
                       lambda m:m["opens"][self.days[127]].pop("SPY"),
                       lambda m:m.update(feed="sip"),
                       lambda m:m["opens"][self.days[130]].update(SPY=float("nan"))]:
            marks = deepcopy(self.marks)
            change(marks)
            with self.assertRaises(ValueError):
                self.score(marks)

    def test_tampering_and_wrong_pin(self):
        with self.assertRaises(ValueError):
            run.grade(self.seal, self.marks, "x", self.done)
        self.seal["weights"]["risk"] = {}
        with self.assertRaises(ValueError):
            self.score()

    def test_no_late_or_premature_locks(self):
        for t in (self.now - timedelta(days=5), self.now+timedelta(hours=6)):
            with self.assertRaises(ValueError):
                run.freeze(self.source, t)

    def test_replay_future_moves_cannot_change_first_decision(self):
        panel = dict(**self.config, names=self.names, dates=self.days,
                     bars={n:{d:[r[n]*1.001,r[n]] for d,r in self.closes.items()} for n in self.names})
        result = run.replay(panel, self.days[126])
        self.assertEqual(result["decisions"][self.days[126]], self.seal["weights"])
        self.assertEqual(result["ledger"][0]["date"], self.days[127])
        panel["bars"]["AAPL"][self.days[127]][1] *= 2
        other = run.replay(panel, self.days[126])
        self.assertEqual(other["decisions"][self.days[126]], self.seal["weights"])
        self.assertAlmostEqual(result["curves"]["spy"][-1],
            10000/1.001*self.closes[self.days[-1]]["SPY"]/panel["bars"]["SPY"][self.days[127]][0])

    def test_cannot_overwrite_earlier_round(self):
        with TemporaryDirectory() as folder:
            filename = Path(folder)/"seal.json"
            run.write(filename, self.seal)
            self.assertEqual(run.read(filename), self.seal)
            with self.assertRaises(FileExistsError):
                run.write(filename, {})


if __name__ == "__main__":
    unittest.main()
