"""Synthetic clock, benchmark and sampling checks. No services or credentials."""
from copy import deepcopy
from datetime import date, timedelta
from unittest.mock import patch
import unittest

from research.paper_league import anticipation as a, earnings
from research.paper_league.test_drift_study import series


def fixture():
    days, bars, packet, f = series()
    packet.update(version=earnings.VERSION, timing={})
    for name in ("COP", "CVX"):
        packet["rows"][name][-1][2] = name
        packet["timing"][name] = [
            days[f]+"T16:00:00Z", 1, name+"-8K", days[f-2]+"T12:00:00Z"]
    for n, lead, reaction, outcome in (
        ("COP",104.,1.06,96.), ("CVX",102.,1.02,102.), ("SPY",101.,1.03,101.),
        ("OXY",100.,1.02,100.), ("SLB",100.,1.02,100.), ("XOM",100.,1.02,100.)):
        bars[n][days[f-3]][1] = lead
        bars[n][days[f+1]][1] = lead*reaction
        bars[n][days[f+23]][0] = outcome
    bars["COP"][days[f-8]][1] = 96.
    bars["CVX"][days[f-8]][1] = 98.
    bars["USO"][days[f-3]][1] = 95.
    return days, bars, packet, f


class Anticipation(unittest.TestCase):
    def test_three_disjoint_windows_and_signed_benchmarks(self):
        days, bars, packet, f = fixture()
        (p, n), _ = a.events(bars, packet)
        self.assertEqual([p[k] for k in ("start","through","candidate","filed","decision","entry","exit")],
                         [days[f+i] for i in (-24,-3,-2,0,1,2,23)])
        self.assertEqual(n["candidateAccession"], "CVX-8K")
        for row, values in ((p, (3.5,4,-4.5,3,3,-5)), (n, (-1,1,-3,-1,1,-1))):
            for key, value in zip(("before","news","after","spyBefore","spyNews","spy"), values):
                self.assertAlmostEqual(row[key], value)
            self.assertAlmostEqual(row["oilPp"], -6)

    def test_same_day_earlier_timestamp_and_utc_rollover(self):
        days, bars, packet, f = fixture()
        packet["timing"]["COP"][-1] = days[f]+"T13:00:00Z"
        packet["timing"]["CVX"][-1] = days[f]+"T01:00:00Z"
        bars["COP"][days[f-1]][1] = bars["CVX"][days[f-2]][1] = 105.
        (p,n), _ = a.events(bars, packet)
        self.assertEqual(p["through"], days[f-1])
        self.assertEqual(n["through"], days[f-2])
        self.assertEqual(a.summarize([p,n])["strictN"], 1)
        for stamp in (days[f]+"T16:00:00Z", days[f]+"T15:00:00", "2021-06-29T15:00:00Z"):
            packet["timing"]["COP"][-1] = stamp
            with self.assertRaises(ValueError):
                a.events(bars,packet)

    def test_no_future_leakage_or_earlier_entry(self):
        days, bars, packet, f = fixture()
        baseline = a.events(bars,packet)[0][0]
        for day in days[f-2:]:
            bars["COP"][day][1] = bars["USO"][day][1] = 500.
        bars["COP"][days[f+1]][0] = 9.
        changed = a.events(bars,packet)[0][0]
        self.assertNotEqual(changed["news"], baseline["news"])
        for key in ("before","oilPp","after","entry","score"):
            self.assertEqual(changed[key], baseline[key])
        bars["COP"][days[f+24]][0] = 500.
        end = a.events(bars,packet)[0][0]
        self.assertNotEqual(end["delayed"],changed["delayed"])
        self.assertEqual(end["after"],changed["after"])

    def test_ineligible_and_unavailable_dates(self):
        days, bars, packet, f = fixture()
        packet["timing"]["COP"][1] = 2
        packet["timing"]["CVX"][-1] = days[21]+"T12:00:00Z"
        rows, skipped = a.events(bars, packet)
        self.assertEqual(rows, [])
        self.assertEqual((skipped["notUnique"], skipped["shortLead"]), (1,1))
        with self.assertRaises(ValueError):
            a.summarize(rows)
        packet["timing"]["CVX"][-1] = days[f-2]+"T12:00:00Z"
        bars["CVX"][days[f-3]][1] = bars["COP"][days[f-3]][1] = 100.
        self.assertEqual(a.events(bars, packet)[1]["flatLead"], 1)
        del bars["XOM"][days[25]]
        with self.assertRaisesRegex(ValueError, "Unaligned"):
            a.events(bars, packet)

    def test_primary_and_shifted_exits_censored_separately(self):
        days, bars, packet, f = fixture()
        def clip(stop):
            return {n:{d:p for d,p in data.items() if d<=days[stop]} for n,data in bars.items()}
        rows, skipped = a.events(clip(f+22),packet)
        self.assertEqual(rows, [])
        self.assertEqual(skipped["pending"], 2)
        rows, _ = a.events(clip(f+23),packet)
        self.assertEqual(len(rows), 2)
        self.assertIsNone(a.summarize(rows)["delayGap"])
        self.assertEqual(a.summarize(rows)["delayN"], 0)

    def test_unbalanced_and_sparse_groups(self):
        _, bars, packet, _ = fixture()
        rows, _ = a.events(bars, packet)
        summary = a.summarize(rows)
        self.assertAlmostEqual(summary["gap"], -1.5)
        self.assertAlmostEqual(summary["spyGap"], -4)
        self.assertAlmostEqual(summary["withinWave"], -1.5)
        self.assertEqual(summary["pairedWaves"], 1)
        self.assertEqual(summary["switched"], 2)
        self.assertAlmostEqual(summary["bufferedGap"], 1.5)
        self.assertEqual(summary["ci"], [None,None])
        self.assertEqual(summary["oilAligned"]["behind"]["n"], 1)
        self.assertEqual(summary["oilOpposed"]["ahead"]["n"], 1)
        self.assertIsNone(summary["oilAligned"]["gap"])
        self.assertIsNone(summary["leaveOneOut"]["CVX"])
        self.assertIsNone(summary["omitLargest"])
        extra = dict(rows[0], wave="different")
        uneven = a.summarize([*rows, extra])
        self.assertAlmostEqual(uneven["trend"], -2)
        self.assertAlmostEqual(uneven["trendBalanced"], -.75)

    def test_resample_paired_waves_with_shared_shocks(self):
        _, bars, packet, _ = fixture()
        rows, _ = a.events(bars, packet)
        waves = [dict(r,wave=str(i),after=r["after"]+i*10) for i in range(7) for r in rows]
        result = a.summarize(waves)
        self.assertEqual(result, a.summarize(waves))
        self.assertEqual(result["waves"], 7)
        for value in result["ci"]:
            self.assertAlmostEqual(value, -1.5)
        self.assertEqual(result["oilAligned"]["ci"], [None,None])

    def test_archive_only_uses_exits_strictly_before_first_iex_open(self):
        days, bars, packet, f = fixture()
        # Shift the synthetic archive by two years and keep packet dates consistent.
        # Subtract 728 calendar days to preserve the weekday calendar.
        old = {d:(date.fromisoformat(d)-timedelta(days=728)).isoformat() for d in days}
        early = {n:{old[d]:p for d,p in data.items()} for n,data in bars.items()}
        archive = deepcopy(packet)
        for n in ("COP","CVX"):
            history = archive["rows"][n]
            for j, row in enumerate(history[:-1]):
                row[0] = str(2010+j)+"-05-01"
                row[1] = str(2010+j)+"-03-31"
            history.insert(-1, [old[days[f]],"2019-06-30","old-"+n,history[-1][-1]])
            archive["timing"]["old-"+n] = [
                old[days[f]]+"T16:00:00Z", 1, "old8-"+n, old[days[f-2]]+"T12:00:00Z"]
        with patch.object(a.drift, "IEX_START", days[0]):
            expected = a.build(bars,early,archive)
            for data in early.values():
                data[days[0]] = [0,0]
            self.assertEqual(expected, a.build(bars,early,archive))
            self.assertLess(expected["earlier"]["last"], expected["iex"]["first"])
