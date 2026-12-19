"""Independent-origin agreement on fictional integer-valued reports."""
from itertools import permutations
import unittest

from research.offline.origin_quorum import demo, source_quorum


A = dict(origin="A", distributor="wire", uid="id1", rev=1, received=10, value=124)
B = dict(A, origin="B", received=15)
CORRECTION = dict(B, uid="id2", rev=2, received=20, value=145)
SECOND = dict(CORRECTION, origin="A", received=25)
REWRITE = dict(CORRECTION, received=30, value=144)


class OriginQuorum(unittest.TestCase):
    def test_rolling_cutoffs_and_permutations(self):
        rows = [A, B, CORRECTION, SECOND, REWRITE]
        cases = [
            (9, "unseen", None, 0, None),
            (10, "single", 1, 1, None),
            (15, "confirmed", 1, 2, 124),
            (20, "single", 2, 1, None),
            (25, "confirmed", 2, 2, 145),
            (30, "disputed", 2, 2, None),
        ]
        for t, state, rev, count, value in cases:
            with self.subTest(cutoff=t):
                expected = dict(state=state, revision=rev, n_origins=count, value=value)
                self.assertEqual(source_quorum([r for r in rows if r["received"] <= t], t), expected)
                for order in permutations(rows):
                    self.assertEqual(source_quorum(iter(order), t), expected)

    def test_distributors_and_uids_do_not_supply_extra_origins(self):
        mirrors = [A, A, dict(A, distributor="mirror"), dict(A, uid="copy"),
                   dict(A, origin=" A ", uid="more")]
        self.assertEqual(source_quorum(mirrors, 15),
                         dict(state="single", revision=1, n_origins=1, value=None))
        # Two independent origins may use the same distributor and local UID.
        self.assertEqual(source_quorum(mirrors + [B], 15),
                         dict(state="confirmed", revision=1, n_origins=2, value=124))

    def test_one_contradiction_blocks_even_a_large_majority(self):
        for change in [dict(uid="id2"), dict(uid="other"), dict(distributor="mirror"),
                       dict(origin="C")]:
            with self.subTest(change=change):
                adverse = dict(REWRITE, **change)
                for rows in [[CORRECTION, adverse], [CORRECTION, SECOND, adverse] + [SECOND] * 50]:
                    value = source_quorum(rows, 30)
                    self.assertEqual(value["state"], "disputed")
                    self.assertIsNone(value["value"])
                    self.assertEqual(value["n_origins"], len({r["origin"] for r in rows}))

    def test_delayed_old_conflict_never_rolls_back_latest(self):
        tape = [A, B, CORRECTION, SECOND, REWRITE]
        delayed = dict(A, origin="C", received=31, value=999)
        self.assertEqual(source_quorum(tape + [delayed], 31), source_quorum(tape, 30))
        third = [dict(row, rev=3, received=32, value=0) for row in (A, B)]
        self.assertEqual(source_quorum(third + tape + [delayed], 32),
                         dict(state="confirmed", revision=3, n_origins=2, value=0))

    def test_invalid_future_content_is_invisible(self):
        for bad in [dict(received=20), dict(A, received=20, uid=" "),
                    dict(A, received=20, distributor=None), dict(A, received=20, origin=0),
                    dict(A, received=20, rev=0), dict(A, received=20, rev=True),
                    dict(A, received=20, rev=1.5), dict(A, received=20, value=False),
                    dict(A, received=20, value="124")]:
            with self.subTest(bad=bad):
                self.assertEqual(source_quorum([A, B, bad], 19), source_quorum([A, B], 19))
                with self.assertRaises(ValueError):
                    source_quorum([A, B, bad], 20)

    def test_invalid_clocks(self):
        for bad in [False, 1.5, "20", None]:
            with self.subTest(clock=bad):
                with self.assertRaises(ValueError):
                    source_quorum([A], bad)
                with self.assertRaises(ValueError):
                    source_quorum([dict(A, received=bad)], 20)

    def test_demo_receipts(self):
        self.assertEqual([(r["cutoff"], r["state"], r["value"]) for r in demo()], [
            (0, "unseen", None), (10, "single", None), (12, "single", None),
            (15, "confirmed", 124), (20, "single", None), (22, "single", None),
            (25, "confirmed", 145), (30, "disputed", None)])
