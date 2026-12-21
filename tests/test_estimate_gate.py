from dataclasses import replace
from itertools import permutations
import unittest

from research.offline.estimate_gate import Estimate, Numbers, Target, pick_estimate


A = Target("A", "2026-09-30")
BASE = Estimate(A, 2, -1, 0, Numbers(0, -2))


def pick(*rows):
    return pick_estimate(A, rows, close=0, release=20)


class EstimateGate(unittest.TestCase):
    def test_prior_close_inclusive_and_missing_clocks(self):
        self.assertEqual(pick(BASE), (Numbers(0, -2), None))
        self.assertEqual(pick(), (None, "missing_estimate"))
        for change, reason in [
            (dict(received=1), "late_receipt"), (dict(received=None), "missing_receipt"),
            (dict(published=1), "invalid_publication"), (dict(published=None), "invalid_publication"),
            (dict(revision=True), "invalid_revision"), (dict(values=Numbers(False, 2)), "invalid_values"),
        ]:
            self.assertEqual(pick(replace(BASE, **change)), (None, reason))
        self.assertEqual(pick_estimate(A, [BASE], close=0, release=0)[1], "invalid_release")

    def test_compatible_units_and_reporting_period(self):
        for field, value, reason in [
            ("period", "annual", "non_quarterly"), ("fiscal_end", None, "invalid_fiscal_end"),
            ("fiscal_end", "2026-02-29", "invalid_fiscal_end"),
            ("fiscal_end", "2026-06-30", "mismatch_fiscal_end"),
            ("issuer", "B", "mismatch_issuer"), ("currency", "EUR", "mismatch_currency"),
            ("basis", "GAAP", "mismatch_basis"), ("scale", "units", "mismatch_scale"),
            ("split_basis", "split_2", "mismatch_split_basis")
        ]:
            other = replace(BASE, target=replace(A, **{field: value}), revision=3)
            self.assertEqual(pick(other), (None, reason))
            self.assertEqual(pick(BASE, other), pick(BASE))

    def test_revision_precedence_and_future_payload(self):
        old = replace(BASE, revision=1, values=Numbers(99, 9))
        late = replace(BASE, revision=3, received=1, values=Numbers(4, 9))
        for rows in permutations([old, BASE, BASE, late]):
            self.assertEqual(pick(*rows), (BASE.values, None))

    def test_withdrawal_is_distinct_from_conflict(self):
        withdrawal = replace(BASE, revision=3, values=None)
        conflict = replace(BASE, revision=3)
        self.assertEqual(pick(BASE, withdrawal), (None, "withdrawn"))
        for rows in permutations([BASE, withdrawal, conflict, conflict]):
            self.assertEqual(pick(*rows), (None, "conflicting_estimate"))
            self.assertEqual(pick(*rows, replace(BASE, revision=4)), (BASE.values, None))
