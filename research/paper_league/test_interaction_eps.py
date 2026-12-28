"""Offline tests for the energy 10-Q extension and strictly later EPS labels."""
from collections import Counter
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
from unittest import TestCase

from research.paper_league import earnings
from research.paper_league import interaction_eps_build as ix


API = Path(__file__).resolve().parents[2]/"api"
RAW = (API/"interaction_eps.json").read_bytes().replace(b"\r\n",b"\n")
DATA = json.loads(RAW)


class EnergyHistory(TestCase):
    def test_frozen_inputs_full_coverage(self):
        self.assertEqual(sha256(RAW).hexdigest(),
                         "ff67d5c5955b951c8df89b999588d457913130685d6a91fd30353cd0b3ba6409")
        old = json.loads((API/"league_earnings.json").read_bytes())
        self.assertEqual(set(DATA["rows"]),set(ix.SYMBOLS))
        dates = [f"{year}-{end}" for year in range(2009,2027)
                 for end in ("03-31","06-30","09-30")]
        for name,rows in DATA["rows"].items():
            self.assertEqual([r[1] for r in rows],dates[int(name!="CVX"):])
            self.assertEqual([r for r in rows if r[0]>="2019-01-01"],old["rows"][name])
            for i in range(8,len(old["rows"][name])):
                current=old["rows"][name][i]
                source=rows.index(current)
                def value(reports,j):
                    return earnings.unexpected([r[3] for r in reports[j-8:j]],reports[j][3])
                self.assertEqual(value(rows,source),value(old["rows"][name],i))
        self.assertEqual(DATA["rows"]["XOM"][-3][2],"0000034088-26-000067")
        self.assertEqual(DATA["rows"]["XOM"][-1][2],"0002115436-26-000020")
        self.assertEqual(DATA["rows"]["COP"][27],
                         ["2018-07-31","2018-06-30",ix.COP_ORIGINAL,1.])

    def test_first_accession_and_comparative(self):
        current=dict(start="2021-04-01",end="2021-06-30",accn="original",
                     filed="2021-07-30",form="10-Q",val=2.)
        comparison=dict(current,start="2020-04-01",end="2020-06-30",val=1.)
        amendment=dict(comparison,accn="amendment",val=3.)
        def calc(rows):
            return ix._pair("original","2021-06-30","2021-07-30",rows)
        self.assertEqual(calc([current,comparison,amendment]),round(1/3,8))
        for missing in ([current,amendment],[current,comparison,comparison],
                        [dict(current,form="10-Q/A"),comparison],
                        [current,dict(comparison,val=float("nan"))]):
            with self.assertRaises(ValueError):
                calc(missing)

    def test_acceptance_is_not_an_announcement(self):
        self.assertEqual(ix.timing_counts(DATA),
                         {"total":266,"unique":231,"ambiguous":35,"medianDays":5.2})
        self.assertEqual({r[2] for series in DATA["rows"].values() for r in series},
                         set(DATA["timing"]))
        for accepted,candidates,acc,stamp in DATA["timing"].values():
            if candidates==1:
                self.assertTrue(acc)
                self.assertLess(stamp,accepted)
            else:
                self.assertIsNone(acc)
                self.assertIsNone(stamp)
        q = dict(filingDate="2026-05-05",acceptanceDateTime="2026-05-05T15:00:00Z")
        early = dict(form="8-K",items="2.02,9.01",filingDate="2026-05-04",
                     acceptanceDateTime="2026-05-04T13:00:00Z",accessionNumber="unique")
        late = dict(early,**q)
        self.assertEqual(ix._timing(q,"2026-03-31",[early,late])[2],"unique")
        self.assertIsNone(ix._timing(q,"2026-03-31",[early,dict(early,accessionNumber="two")])[2])

    def test_consecutive_quarters_only(self):
        out=Counter()
        for name,rows in DATA["rows"].items():
            for a,b,s,t in ix.transitions(rows):
                self.assertEqual(a[1][:4],b[1][:4])
                self.assertEqual(int(b[1][5:7])-int(a[1][5:7]),3)
                out[s>0,t>0]+=1
        self.assertEqual(out,{(True,True):43,(True,False):12,(False,False):73,(False,True):22})

    def test_no_filing_day_move_or_lookahead(self):
        sequence=DATA["rows"]["COP"][:10]
        report,next_report=sequence[-2:]
        start=date.fromisoformat(report[0])-timedelta(days=70)
        size=(date.fromisoformat(next_report[0])-start).days+2
        days=[d.isoformat() for d in (start+timedelta(days=i) for i in range(size))
              if d.weekday()<5]
        packet=dict(rows={"COP":sequence},asof=ix.ASOF)
        panel={s:{d:[10.,10.] for d in days} for s in ("USO","SPY")}
        prior=days[days.index(report[0])-1]
        panel["USO"][prior][1]=11.
        original=ix.regime(packet,panel)
        self.assertEqual(sum(original.values()),1)
        for d in days:
            if d>=report[0]:
                panel["USO"][d][1]=1.
        self.assertEqual(ix.regime(packet,panel),original)
        self.assertFalse(ix.regime(dict(packet,asof=report[0]),panel))
        del panel["SPY"][prior]
        with self.assertRaises(ValueError):
            ix.regime(packet,panel)

    def test_year_resampling_preserves_paired_signs(self):
        counts=Counter({(n,str(y),k,o):1 for y in range(2021,2026)
                        for n,k,o in [("A","same","persistent"),("B","opposite","reversed")]})
        self.assertEqual(ix.year_range(counts),[100.,100.])
        self.assertEqual(ix.tally(counts)["opposite"],[0,5,0])
