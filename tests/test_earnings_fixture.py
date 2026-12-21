"""No external data or app imports."""
from dataclasses import replace
import unittest

from research.offline.earnings_fixture import compare, examples, outcome


class EarningsFixture(unittest.TestCase):
    def test_first_event(self):
        a = examples()[0]
        self.assertEqual(outcome(a, False), ("closed", 40000, 30000))
        self.assertEqual(outcome(a, True), ("cash", 0, 0))

    def test_cash_rules_and_unresolved_marks(self):
        result = compare(examples())
        self.assertEqual([x["eps"] for x in result["events"]], [
            "closed", "cash", "unresolved", "no entry", "no entry", "ineligible"])
        self.assertEqual(result["unresolved_per_rule"], [1, 1])
        self.assertEqual(result["paired_delta_usd"], -300)

    def test_missing_exit_on_one_side_cannot_be_zero(self):
        result = compare([replace(examples()[0], exit=None)])
        self.assertIsNone(result["paired_delta_usd"])
        self.assertEqual(result["unresolved_differences"], 1)

    def test_earliest_cutoff_and_matching(self):
        a = examples()[0]
        for k, v in [("estimate_received", 1), ("actual_received", 101),
                     ("release", 23), ("estimated_basis", "GAAP"), ("period", "annual"),
                     ("estimated_end", "2026-06-30")]:
            self.assertEqual(outcome(replace(a, **{k:v}), False)[0], "ineligible")
        for sec, market in [(60, 60), (-1, -1), (1, 0)]:
            q = replace(a.entry, seconds=sec, market_seconds=market)
            self.assertEqual(outcome(replace(a, entry=q), False)[0], "no entry")
        self.assertEqual(outcome(replace(a, exit=replace(a.exit, session=4)), False)[0], "unresolved")

    def test_multiple_quarters(self):
        a = examples()[0]
        with self.assertRaises(ValueError):
            compare([a, a])
        b = replace(a, fiscal_end="2026-06-30", estimated_end="2026-06-30")
        self.assertEqual(compare([a,b])["paired_delta_usd"], -600)

    def test_one_issuer_quarter_counts_once_across_bases(self):
        a = examples()[0]
        gaap = replace(a, basis="GAAP", estimated_basis="GAAP")
        # The GAAP copy would otherwise double one event: -300 becomes -600.
        for rows in ([a, gaap], [gaap, a]):
            with self.assertRaisesRegex(ValueError, "Duplicate issuer-quarter"):
                compare(rows)
        self.assertEqual(compare([a])["paired_delta_usd"], -300)
        self.assertEqual(len(compare([gaap])["events"]), 1)
        # Distinct issuers in the same quarter, and one issuer in distinct quarters, stay separate.
        other_issuer = replace(a, ticker="ZZZ", basis="GAAP", estimated_basis="GAAP")
        self.assertEqual(len(compare([a, other_issuer])["events"]), 2)
        other_quarter = replace(gaap, fiscal_end="2026-06-30", estimated_end="2026-06-30")
        self.assertEqual(len(compare([a, other_quarter])["events"]), 2)
