"""No network, app, accounts, credentials or wall-clock dependency."""
import asyncio
from copy import deepcopy
from datetime import datetime, time, timezone
import json
from math import fsum
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import AsyncMock, patch
from types import SimpleNamespace

import numpy as np

from api import paper_feed
from research.paper_league import challenge as ch, run, score


PLAN = run.read(ch.PLAN)
BASE = run.read(score.ROUND)
DAYS = PLAN["sessions"]
TICKERS = PLAN["names"] + ch.PROXIES


def prices(count=22):
    rng = np.random.default_rng(20261224)
    dates = PLAN["warmup"] + DAYS[:count]
    return {n:dict(zip(dates, (100+rng.normal(size=(len(dates),2))).tolist())) for n in TICKERS}


def response(bars):
    def one(d, p):
        stamp = datetime.combine(datetime.fromisoformat(d).date(), time(), run.ET)
        return dict(t=stamp.astimezone(timezone.utc).isoformat(), o=p[0],c=p[1],
                    h=max(p),l=min(p),v=2000)
    data = {n:[one(d,p) for d,p in b.items()] for n,b in bars.items()}
    return SimpleNamespace(status_code=200,content=json.dumps({"bars":data}).encode())


class Directional(TestCase):
    def test_lock_files_and_public_evidence(self):
        ch.validate(PLAN,BASE,run.read(ch.EVENTS))
        web = ch.PLAN.parents[1]/"web/src/components/PaperLeague/directional.json"
        packet = run.read(web)
        self.assertEqual(packet["digest"],PLAN["digest"])
        self.assertEqual(packet["first"]["models"],PLAN["initial"])
        self.assertEqual(packet["names"],PLAN["names"][:-1])
        self.assertEqual(len(packet["history"]["dates"]),181)
        for k in ch.MODELS:
            t = packet["history"]["tests"][k]
            self.assertLessEqual(t["wins"],t["active"])
            self.assertAlmostEqual(sum(t["byTicker"].values()), t["gross"], places=6)
            self.assertLess(t["ci"][0],0)
            self.assertGreater(t["ci"][1],0)

    def test_cannot_change_launch_or_earnings(self):
        changed = deepcopy(PLAN)
        changed["initial"]["earnings"]["scores"]["ORCL"]=1
        with self.assertRaises(ValueError):
            ch.validate(changed,BASE,run.read(ch.EVENTS))
        with self.assertRaises(ValueError):
            ch.validate(PLAN,BASE,{})
        changed["lockedUtc"]="2026-12-28T14:30:00+00:00"
        changed["digest"]=run.digest({k:v for k,v in changed.items() if k!="digest"})
        with self.assertRaises(ValueError):
            ch.validate(changed,BASE,run.read(ch.EVENTS))

    def test_bounds_even_for_extreme_conflict(self):
        names=PLAN["names"][:-1]
        for n in range(37):
            w=ch.weights(names,{s:1 if i<n else -1 for i,s in enumerate(names)})
            self.assertAlmostEqual(fsum(w.values()),1.)
            self.assertGreaterEqual(min(w.values()),0.)
            self.assertLessEqual(max(w.values()),2/36)
        for scores in ({"SPY":.5},{"MSFT":True},{"V":float("inf")},{"COST":-1.01}):
            with self.assertRaises(ValueError):
                ch.weights(names,scores)

    def test_only_prior_closes_and_opening_marks(self):
        bars=prices()
        original=ch.forward(PLAN,bars)
        other=deepcopy(bars)
        for series in other.values():
            series[DAYS[5]][1]*=1.5
            for d in DAYS[6:]:
                series[d]=[series[d][0]*3.21,series[d][1]*5.43]
        after=ch.forward(PLAN,other)
        self.assertEqual(original["reviews"][:2],after["reviews"][:2])
        for k,curve in original["curves"].items():
            self.assertEqual(curve[:7],after["curves"][k][:7])
        self.assertEqual([r["opened"] for r in original["reviews"]],DAYS[::5])
        self.assertNotIn(DAYS[-1],{t["date"] for t in original["trades"]})
        self.assertTrue(all(t["decisionDate"]<t["date"] for t in original["trades"]))
        self.assertEqual(len(original["dates"]),23)
        for row in original["rows"].values():
            self.assertGreater(row["cost"],0)
        for field in ("units","price","bars","cashAfter"):
            self.assertNotIn('"'+field+'"',json.dumps(original,allow_nan=False))

    def test_decision_waits_for_next_open_and_no_lookahead_on_restart(self):
        bars=prices()
        full=ch.forward(PLAN,bars)
        small={n:{d:v for d,v in series.items() if d<=DAYS[4]} for n,series in bars.items()}
        pending=ch.forward(PLAN,small)
        self.assertIsNone(pending["reviews"][-1]["opened"])
        self.assertEqual(pending["reviews"][-1]["models"],full["reviews"][1]["models"])
        self.assertEqual(pending["trades"],[t for t in full["trades"] if t["date"]<=DAYS[4]])
        self.assertEqual(full,ch.forward(PLAN,bars))

    def test_incomplete_or_invalid_proxy(self):
        stuck=prices()
        for d in DAYS[1:5]:
            stuck["MSFT"][d][1]=99.
        with self.assertRaisesRegex(ValueError,"stale"):
            ch.forward(PLAN,stuck)
        for missing in ("UNG","MSFT","SPY"):
            bars=prices()
            del bars[missing][DAYS[1]]
            with self.assertRaises(ValueError):
                ch.forward(PLAN,bars)
        bars=prices()
        bars["USO"][DAYS[-1]][1]=float("nan")
        with self.assertRaises(ValueError):
            ch.forward(PLAN,bars)


class Feed(IsolatedAsyncioTestCase):
    async def test_isolated_refresh_and_one_day_fees(self):
        original=paper_feed.PaperFeed(BASE,score.forward)
        extra=paper_feed.PaperFeed(PLAN,ch.forward,energy_proxies=True)
        self.assertEqual(original._names,BASE["names"])
        self.assertEqual(extra._names,TICKERS)
        bars=prices(2)
        regular={k:bars[k] for k in BASE["names"]}
        del bars["UNG"][DAYS[1]]
        original._request=AsyncMock(return_value=response(regular))
        extra._request=AsyncMock(return_value=response(bars))
        with patch.object(paper_feed,"_now",return_value=datetime.fromisoformat("2026-12-29T22:00:00Z")):
            await asyncio.gather(original._poll("fake","none"),extra._poll("fake","none"))
        self.assertEqual(original.snapshot()["asof"],DAYS[1])
        self.assertEqual(len(original.snapshot()["result"]["standings"]),7)
        snap=extra.snapshot()
        self.assertEqual(snap["state"],"partial")
        self.assertEqual(snap["asof"],DAYS[0])
        self.assertEqual(snap["result"]["reviews"][0]["models"],PLAN["initial"])
        for row in snap["result"]["rows"].values():
            self.assertAlmostEqual(row["equity"],10000/1.001,places=6)
            self.assertAlmostEqual(row["cost"],10000-10000/1.001,places=6)
