"""Paper-only controls for the two late entrants. No web service or credentials."""
from copy import deepcopy
from datetime import datetime
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from research.paper_league import interaction as ix, interaction_live as live, challenge as ch, run

SPEC=run.read(ch.PLAN)
FIXED=run.read(ix.LOCK)
ROLL=run.read(live.LOCK)
DAYS=SPEC["warmup"]+SPEC["sessions"]
WEB=ch.PLAN.parents[1]/"web/src/components/PaperLeague"


def synthetic():
    rng=np.random.default_rng(4271)
    return {s:dict(zip(DAYS,(100+rng.normal(size=(len(DAYS),2))).tolist()))
            for s in SPEC["names"]+ch.PROXIES}


class OilTest(TestCase):
    def test_lock_before_open_and_dashboard(self):
        ix.verify(FIXED,SPEC)
        live.verify(ROLL,FIXED,SPEC)
        archive=run.read(WEB/"oil.json")
        for k,ref,digest in (("confirmed",FIXED,"confirmation"),("rolling",ROLL,"rollingLock")):
            self.assertEqual(archive[digest],ref["digest"])
            self.assertEqual(archive["first"][k],ref["initial"])
            self.assertEqual(len(archive["curves"][k]),181)
            self.assertEqual(archive["curves"][k][-1],archive["rows"][k]["equity"])
            self.assertAlmostEqual(archive["rows"][k]["returnPct"],
                                   109.69324349 if k=="confirmed" else 108.90853773,places=6)
        self.assertEqual(archive["earlier"]["windows"],497)
        self.assertLess(archive["earlier"]["last"],"2023-05-19")

    def test_strict_cutoff_after_weekend_and_price_changes(self):
        days=DAYS[:127]
        prices=np.arange(100.,227.)
        spy=np.ones(len(days))*100
        events=run.read(ch.EVENTS)
        scores=SPEC["initial"]["earnings"]["scores"]
        original=ix.classify(days,prices,spy,events,scores)
        self.assertEqual(original["OXY"]["through"],"2026-11-06")
        prices[days.index("2026-10-28"):]*=.01
        after=ix.classify(days,prices,spy,events,scores)
        self.assertEqual(original["SLB"],after["SLB"])
        self.assertNotEqual(original["OXY"]["agree"],after["OXY"]["agree"])
        with self.assertRaises(ValueError):
            ix.classify(days[-40:],prices[-40:],spy[-40:],events,scores)

    def test_equal_or_conflicting_sign_is_neutral(self):
        for sig in (1.,-1.):
            s={"XOM":sig,"GE":-.3}
            for oil in (105.,100.,95.):
                b={n:{DAYS[-22]:[100,100],DAYS[-1]:[100,v]} for n,v in (("USO",oil),("SPY",100.))}
                r=live.rolling(DAYS,b,s)["scores"]
                self.assertEqual("XOM" in r,sig*(oil-100)>0)
                self.assertEqual(r["GE"],-.3)
                w=ch.weights(SPEC["names"][:-1],r)
                self.assertAlmostEqual(sum(w.values()),1.)
                self.assertTrue(all(0<=v<=2/36 for v in w.values()))

    def test_prefixes_pending_and_replay(self):
        bars=synthetic()
        before=deepcopy(bars)
        expected=ch.forward(SPEC,bars)
        full=live.forward(SPEC,bars)
        self.assertEqual(full["confirmation"],FIXED["digest"])
        self.assertEqual(full["rollingLock"],ROLL["digest"])
        for k in ("curves","rows"):
            for book,v in expected[k].items():
                self.assertEqual(v,full[k][book])
            # The original 39-column panel is sliced, while the new pass has
            # 37 contiguous columns. BLAS reduction order can differ by a few ulps.
            same,copy=full[k]["earnings"],full[k]["confirmed"]
            if k=="rows":
                self.assertEqual(same.keys(),copy.keys())
                same,copy=list(same.values()),list(copy.values())
            np.testing.assert_allclose(same,copy,rtol=0,atol=1e-8)
        self.assertEqual(len(full["rows"]),7)
        self.assertEqual(before,bars)
        for n in (1,5,6,10,15,16,20,21,22):
            partial={k:{d:v[d] for d in DAYS[:127+n]} for k,v in bars.items()}
            out=live.forward(SPEC,partial)
            for k in ("confirmed","rolling"):
                self.assertEqual(out["curves"][k],full["curves"][k][:n+1])
                self.assertEqual([r["models"][k] for r in out["reviews"]],
                                 [r["models"][k] for r in full["reviews"][:len(out["reviews"])]])
            if n%5==0:
                self.assertIsNone(out["reviews"][-1]["opened"])
        self.assertTrue(all(t["decisionDate"]<t["date"]<DAYS[-1] for t in full["trades"]))
        self.assertEqual(full,live.forward(SPEC,bars))

    def test_lock_cannot_change(self):
        altered=deepcopy(ROLL)
        altered["initial"]["scores"]["OXY"]=1.
        with self.assertRaises(ValueError):
            live.verify(altered,FIXED,SPEC)
        altered["lockedUtc"]="2026-12-28T14:30:00+00:00"
        altered["digest"]=run.digest({k:v for k,v in altered.items() if k!="digest"})
        with self.assertRaises(ValueError):
            live.verify(altered,FIXED,SPEC)
        with self.assertRaises(ValueError):
            ix.seal(SPEC,synthetic(),datetime.fromisoformat("2026-12-27T21:00:00Z"))

    def test_missing_lock_leaves_original_competitors(self):
        bars=synthetic()
        with patch.object(ix,"LOCK",WEB/"not-an-edition.json"):
            result=live.forward(SPEC,bars)
        self.assertEqual(result["rollingLock"],"unavailable")
        self.assertEqual(result["confirmation"],"unavailable")
        self.assertEqual(result["curves"],ch.forward(SPEC,bars)["curves"])

    def test_event_counts_and_no_inferred_fourth_quarter(self):
        data=run.read(WEB/"responses.json")
        rows=data["recent"]
        self.assertEqual(len(rows),95)
        self.assertEqual(sum(r["aligned"] and r["spy"][1]>0 for r in rows),40)
        self.assertEqual(sum(not r["aligned"] and r["spy"][1]>0 for r in rows),20)
        self.assertEqual(sum(r["spy"][2] is None for r in rows),5)
        self.assertEqual(sum(r["repeat"] is True for r in data["extended"]),116)
        self.assertEqual(sum(r["repeat"] is False for r in data["extended"]),34)
        self.assertTrue(all(r["repeat"] is None for r in data["extended"] if r["quarter"].endswith("Q3")))
        self.assertEqual(data["matched"],58)
        self.assertTrue(all(r["filed"]<r["entry"] for r in data["extended"]))
