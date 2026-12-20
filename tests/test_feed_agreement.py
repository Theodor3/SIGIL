"""Synthetic discrepancy-panel tests. No app or data-provider imports."""
from dataclasses import replace
import unittest

from research.offline.feed_agreement import Report, check


class FeedAgreement(unittest.TestCase):
    def setUp(self):
        a = Report("A", "A1", 1, 123, 68000, 63000)
        b = Report("B", "B2", 2, 145, 90000, 88000)
        self.tape = [
            a, replace(a, source="B", uid="B1", sales=124, received=73000), b,
            replace(a, received=94000), replace(b, source="A", uid="A2", received=98000),
            replace(a, source="C", uid="C1", sales=130, received=103000),
            replace(b, source="D", uid="D2", currency="EUR", sales=162, received=105000),
            replace(b, sales=144, received=106000),
        ]

    def test_revision_and_first_receipt(self):
        cases = [(67999, "unavailable", None), (68000, "single", 1), (73000, "disagreement", 1),
                 (90000, "single", 2), (94000, "single", 2), (98000, "confirmed", 2),
                 (103000, "confirmed", 2), (105000, "confirmed", 2), (105999, "confirmed", 2),
                 (106000, "disagreement", 2)]
        for ms, state, version in cases:
            r = check(self.tape, ms)
            self.assertEqual((r["state"], r["revision"]), (state, version))
            self.assertEqual(r["confirmed"], 145 if state == "confirmed" else None)
            self.assertEqual(r["excluded"], int(ms >= 105000))
            self.assertEqual(r["conflict"], ms >= 106000)
            self.assertEqual(r, check(self.tape[::-1], ms))
            self.assertEqual(r, check([x for x in self.tape if x.received <= ms], ms))

    def test_mirror_duplicate_never_confirms(self):
        a = self.tape[0]
        self.assertEqual(check([a, a, replace(a, uid="mirror")], 68000)["state"], "single")

    def test_padded_identity_cannot_confirm_its_own_origin(self):
        a = self.tape[0]
        for padded in [replace(a, source="A "), replace(a, source=" A"), replace(a, source="A\t"),
                       replace(a, uid="A1 "), replace(a, source="A ", uid="A1 ")]:
            with self.assertRaises(ValueError):
                check([a, padded], 68000)
            # Rejected even alone: a padded row is never a vote.
            with self.assertRaises(ValueError):
                check([padded], 68000)
        # The padded copy is still ignored before it arrives.
        late = replace(a, source="A ", received=69000)
        self.assertEqual(check([a, late], 68000)["state"], "single")
        # A genuinely independent source with the same value still confirms.
        confirmed = check([a, replace(a, source="B", uid="B1")], 68000)
        self.assertEqual((confirmed["state"], confirmed["confirmed"]), ("confirmed", 123))
        self.assertEqual(confirmed["votes"], [("A", 123), ("B", 123)])

    def test_rewritten_id_preserves_both_claims_without_confirming(self):
        before = check(self.tape, 105999)
        after = check(self.tape, 106000)
        self.assertEqual(before["votes"], [("A", 145), ("B", 145)])
        self.assertEqual(after["votes"], [("A", 145), ("B", 144), ("B", 145)])
        self.assertTrue(after["conflict"])
        self.assertIsNone(after["confirmed"])
        self.assertEqual(check(self.tape, 105999), before)

    def test_unmatched_dimensions_and_future_data(self):
        a = self.tape[0]
        for key, value in [("end", "2025-09-30"), ("issuer", "OTHER"), ("unit", "thousand"),
                           ("currency", "EUR"), ("period", "annual"), ("basis", "adjusted")]:
            bad = replace(a, source="B", revision=3, **{key:value})
            self.assertEqual(check([bad, a], 70000)["revision"], 1)
        invalid = replace(a, published=80000)
        self.assertEqual(check([invalid], 67999)["state"], "unavailable")
        with self.assertRaises(ValueError):
            check([invalid], 68000)

    def test_two_matching_sources_cannot_outvote_a_conflict(self):
        a = self.tape[0]
        same = replace(a, source="B")
        different = replace(a, source="C", sales=130)
        self.assertIsNone(check([a, same, different], 68000)["confirmed"])


if __name__ == "__main__":
    unittest.main()
