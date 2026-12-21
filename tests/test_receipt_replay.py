"""Offline, adversarial timing checks. Run with DuckDB in the research environment."""
import unittest
from importlib.util import find_spec

if find_spec("duckdb") is None:
    raise unittest.SkipTest("Optional offline lab requires DuckDB")

from research.offline.receipt_replay import replay, tape


class ReplayTiming(unittest.TestCase):
    def test_receipt_boundaries(self):
        ms = [63000, 67999, 68000, 97000, 97999, 98000]
        p = replay(rows=[], audit_ms=ms)
        self.assertEqual([x["ms"] for x in p["audit"]], ms)
        self.assertEqual([x["sales"] for x in p["audit"]], [None, None, 123, 123, 123, 145])
        self.assertEqual([x["report_ms"] for x in p["audit"]], [None, None, 68000, 68000, 68000, 98000])
        self.assertEqual(len(p["frames"]), 181)

    def test_simultaneous_quotes_and_exact_expiry(self):
        rows = [
            ("Q", 79970, 80000, 9900, 10000),
            ("R", 80000, 80000, 10100, 10300),
            ("S", 81100, 87000, 10500, 10700),
            ("S", 81100, 88000, 10500, 10700),
        ]
        for quotes in (rows, rows[::-1]):
            p = replay(quotes, [], audit_ms=[79999, 80000, 82000, 82001, 87000])
            self.assertEqual([(x["mid"], x["age"]) for x in p["audit"]],
                             [(None, None), (102, 0), (102, 2000), (None, 2001), (None, 5900)])
            w = p["windows"]["1"]
            self.assertEqual([b["n"] for b in w["bars"][79:82]], [0, 1, 0])
            self.assertEqual(w["bars"][80]["c"], 102)
            self.assertEqual(w["late"], [80000, 87000])
            self.assertEqual(p["frames"][88]["duplicates"], 1)

    def test_original_arriving_last_cannot_replace_correction(self):
        # An earlier-published revision keeps the test's timestamps physically possible.
        docs = [("A", "FIX", 63000, 68000, 123), ("A", "FIX", 66000, 67000, 145),
                ("A", "FIX", 66000, 76500, 145), ("X", "OTHER", 66500, 67000, 900)]
        for entries in (docs, docs[::-1]):
            p = replay([], entries, audit_ms=[66999, 67000, 68000, 76500])
            self.assertEqual([f["sales"] for f in p["audit"]], [None, 145, 145, 145])
            self.assertEqual(len(p["reports"]), 1)
            self.assertEqual(p["reports"][0]["received"], 67000)

    def test_tie_on_arrival_and_reused_doc_ids(self):
        early = ("A", "FIX", 63000, 68000, 123)
        later = ("A", "FIX", 95000, 98000, 145)
        p = replay([], [later, early, later])
        self.assertEqual([f["sales"] for f in p["frames"][97:99]], [123, 145])
        self.assertEqual(len(p["reports"]), 2)
        p = replay([], [later, ("B", "FIX", 63000, 98000, 123)])
        self.assertEqual([f["sales"] for f in p["frames"][97:99]], [None, 145])

    def test_bad_inputs_fail_closed(self):
        for rows, docs in [
            ([("Q", 1, 0, 1, 2)], []),
            ([("Q", 1, 1, 1, 2), ("Q", 1, 2, 2, 3)], []),
            ([], [("A", "FIX", 95000, 67000, 145)]),
            ([], [("A", "FIX", 1, 2, 123), ("A", "FIX", 1, 3, 145)]),
        ]:
            with self.assertRaises(ValueError):
                replay(rows, docs)

    def test_every_snapshot_and_closed_bar_against_python(self):
        rows = tape()
        p = replay(rows)
        first = {}
        for row in sorted(rows, key=lambda q: q[2]):
            first.setdefault(row[0], row)
        valid = sorted((q for q in first.values() if q[4] >= q[3] > 0),
                       key=lambda q: (q[1], q[0]))
        for f in p["frames"]:
            ms = f["t"]*1000
            q = next((q for q in reversed(valid) if q[2] <= ms), None)
            age = ms - q[1] if q else None
            self.assertEqual(f["age"], age)
            self.assertEqual(f["mid"], (q[3]+q[4])/200 if q and age <= 2000 else None)
            self.assertEqual(f["sales"], None if ms < 68000 else 123 if ms < 98000 else 145)
            seen = [q for q in rows if q[2] <= ms]
            self.assertEqual(f["messages"], len(seen))
            self.assertEqual(f["duplicates"], len(seen)-len({q[0] for q in seen}))
            self.assertEqual(f["invalid"], len({q[0] for q in seen if q[3] > q[4]}))
        for key, w in p["windows"].items():
            step = int(key)*1000
            self.assertEqual(len(w["bars"]), 180000//step)
            for i, b in enumerate(w["bars"]):
                end = (i+1)*step
                self.assertEqual(b["t"]*1000, end)
                values = [(q[3]+q[4])/200 for q in valid if end-step <= q[1] < end and q[2] < end]
                ohlc = (values[0], max(values), min(values), values[-1]) if values else (None,)*4
                self.assertEqual(tuple(b[k] for k in "ohlc"), ohlc)
                self.assertEqual(b["n"], len(values))
            self.assertEqual(w["late"], sorted(q[2] for q in valid if q[2]//step > q[1]//step))


if __name__ == "__main__":
    unittest.main()
