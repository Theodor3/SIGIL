"""Paper round invariants using the sealed signal and synthetic prices only."""
from copy import deepcopy
import json
from pathlib import Path
import unittest
import numpy as np
from research.paper_league import score, run


class RoundTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s = run.read(score.ROUND)
        days = cls.s["warmup"] + cls.s["sessions"]
        rng = np.random.default_rng(536)
        cls.bars = {n:{d:[float(p), float(p*1.001)]
                        for d,p in zip(days, 100*np.cumprod(1+rng.normal(0,.01,len(days))))}
                    for n in cls.s["names"]}

    def test_seals_and_original_books(self):
        result = score.forward(self.s,self.bars)
        self.assertEqual(len(result["standings"]), 7)
        self.assertEqual(len(result["reviews"]), 5)
        for book,weights in self.s["weights"].items():
            first,last = self.s["sessions"][0],self.s["sessions"][-1]
            final = sum(w*self.bars[n][last][0]/self.bars[n][first][0] for n,w in weights.items())
            self.assertAlmostEqual(result["curves"][book][-1], 10000/1.001*final, places=5)
        self.assertEqual(result["curves"]["study"][:6],result["curves"]["adaptive"][:6])
        self.assertNotEqual(result["curves"]["study"][-1],result["curves"]["adaptive"][-1])
        self.assertEqual({t["date"] for t in result["trades"] if t["strategy"]=="adaptive"},
                         set(self.s["sessions"][0:21:5]))
        for t in result["trades"]:
            self.assertLess(t["decisionDate"],t["date"])
            self.assertFalse({"price","units","account","positions","qty","order_id"} & t.keys())
        json.dumps(result,allow_nan=False)

    def test_no_future_close_in_earlier_decisions(self):
        full=score.forward(self.s,self.bars)
        days=self.s["sessions"]
        part=score.forward(self.s,{n:{d:r for d,r in rows.items() if d<=days[4]}
                                   for n,rows in self.bars.items()})
        self.assertEqual(part["pending"]["adaptive"],full["reviews"][1]["weights"])
        self.assertEqual(part["reviews"],full["reviews"][:2])
        later=deepcopy(self.bars)
        later["AAPL"][days[5]][1]*=1.5
        alt=score.forward(self.s,later)
        self.assertEqual(alt["reviews"][:2],full["reviews"][:2])
        self.assertEqual(alt["curves"]["adaptive"][:11],full["curves"]["adaptive"][:11])
        self.assertNotEqual(alt["reviews"][2],full["reviews"][2])

    def test_tamper_and_missing_prices(self):
        edited = deepcopy(self.s)
        edited["weights"]["momentum"] = {}
        with self.assertRaises(ValueError):
            score.forward(edited,self.bars)
        missing = deepcopy(self.bars)
        missing["AAPL"].pop(self.s["sessions"][1])
        with self.assertRaises(ValueError):
            score.forward(self.s,missing)

    def test_browser_payload_bound_to_seal(self):
        root=Path(__file__).resolve().parents[1]
        history=run.read(root/"web/src/components/PaperLeague/replay.json")
        self.assertEqual(history["roundDigest"], self.s["roundDigest"])
        self.assertEqual(history["weights"], self.s["weights"])
        self.assertEqual(history["locked"], self.s["signal"])
        self.assertEqual(len(history["curves"]),7)
        for b in history["standings"]:
            self.assertAlmostEqual(history["curves"][b["strategy"]][-1], b["equity"])
            self.assertAlmostEqual(b["equity"],10000+b["realized"]+b["unrealized"],places=5)
        payload=json.dumps(history)
        for name in ['"price"', '"open"', '"order_id"', '"cashAfter"', '"account"', '"units"']:
            self.assertNotIn(name,payload)
