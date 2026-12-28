"""Synthetic tests for the prespecified reversal comparison."""
from copy import deepcopy
from collections import Counter
import unittest

from research.paper_league import reversal_check as check
from research.paper_league.test_anticipation import fixture


def panel():
    days, bars, packet, f = fixture()
    row = check.a.events(bars, packet)[0][0]
    assert f == 51
    # Real lead ends at 48, real entry 53, exit 74. Shift 26 sessions.
    bars["COP"][days[22]][1] = 90.
    bars["COP"][days[27]][0] = 200.
    bars["COP"][days[48]][0] = 220.
    return days, bars, row


class ReversalCheck(unittest.TestCase):
    def test_shift_keeps_five_session_gap_and_omits_eps(self):
        days, bars, row = panel()
        def observe():
            return check.observe(bars, days, [row], {})[0][0]
        result = observe()
        self.assertAlmostEqual(result["real"], 4.5)
        self.assertAlmostEqual(result["placebo"], 10.)
        self.assertEqual((result["direction"], result["placeboDirection"]), (-1, 1))
        for field in ("score", "before", "after", "oilPp"):
            del row[field]
        bars["COP"][days[49]] = [12., 250.]
        bars["COP"][days[23]][1] = 130.
        self.assertEqual(observe(), result)
        bars["COP"][days[48]][0] = 185.
        self.assertAlmostEqual(observe()["placebo"], -7.5)
        self.assertEqual(observe()["real"], result["real"])
        row["entry"] = days[54]
        with self.assertRaises(ValueError):
            observe()

    def test_insufficient_lead_and_flat_prior_are_not_zeroes(self):
        days, bars, row = panel()
        data = check.summarize(*check.observe(bars,days[2:],[row],{}))
        self.assertEqual((data["n"],data["shortLead"],data["matched"]), (1,1,0))
        self.assertIsNone(data["gap"])
        self.assertEqual(data["ci"], [None,None])
        bars["COP"][days[22]][1] = 100.
        data = check.summarize(*check.observe(bars,days,[row],{}))
        self.assertEqual((data["flat"],data["matched"]), (1,0))

    def test_disclosures_and_inclusive_peer_check(self):
        days, bars, row = panel()
        ranges = {"XOM":[(days[27], days[27])], "COP":[(days[49],days[50])]}
        data = check.summarize(*check.observe(bars,days,[row],ranges))
        self.assertEqual((data["matched"],data["peerNews"],data["quietN"]), (1,1,0))
        self.assertIsNone(data["quietGap"])
        ranges["COP"].append((days[40],days[48]))
        data = check.summarize(*check.observe(bars,days,[row],ranges))
        self.assertEqual((data["matched"],data["issuerNews"]), (0,1))

    def test_unique_and_ambiguous_disclosures(self):
        rows = {k:[] for k in check.drift.NAMES}
        rows["COP"] = [("2026-04-29","2026-03-31","cop",None)]
        eps = dict(rows=rows,timing={"cop":["2026-04-29T14:00:00Z",1,"item","2026-04-27T01:00:00Z"]})
        self.assertIn(("2026-04-26","2026-04-26"), check.disclosures(eps)["COP"])
        eps["timing"]["cop"][1:] = [2,None,None]
        self.assertIn(("2026-03-31","2026-04-29"), check.disclosures(eps)["COP"])

    def test_block_range_uses_paired_differences(self):
        days, bars, row = panel()
        baseline = check.observe(bars,days,[row],{})[0][0]
        rows = [dict(baseline, wave=i, real=2.+i, placebo=1.+i) for i in range(7)]
        check1 = check.summarize(rows, Counter())
        self.assertEqual(check1["ci"], [1.,1.])
        self.assertEqual(check1["omitWaveRange"], [1.,1.])
        for item in rows:
            item["wave"] = 1
        self.assertEqual(check.summarize(rows, Counter())["ci"], [None,None])

    def test_different_vendor_calendar_rejected(self):
        days, bars, row = panel()
        eps = {"asof":days[-1]}
        study = dict(version=check.a.VERSION, filingDigest=check.run.digest(eps),
                     iex={"events":[row]},earlier={"events":[dict(row,exit="2019-05-01",accession="old")]})
        changed = deepcopy(bars)
        for prices in changed.values():
            del prices[days[-1]]
        from unittest.mock import patch
        with patch.object(check.drift, "IEX_START", days[0]):
            with self.assertRaisesRegex(ValueError, "calendars"):
                check.build(study, bars, changed, eps)
