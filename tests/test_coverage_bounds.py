"""Synthetic offline checks for the eligible-roster denominator."""
from decimal import Decimal
from fractions import Fraction
import json
import unittest

from research.offline.coverage_bounds import Stratum, coverage_bounds, demo


class CoverageBounds(unittest.TestCase):
    def test_demo_and_exact_estimates(self):
        rows = [Stratum("large", 60, 54, 5400), Stratum("small", 40, 10, 3000)]
        result = coverage_bounds(iter(rows), -500, 500)
        expected = dict(eligible=100, observed=64, missing=36,
                        missing_by_group={"large": 6, "small": 30},
                        accepted_mean_bps=Fraction(525, 4), post_stratified_mean_bps=180,
                        lower_bps=-96, upper_bps=264)
        self.assertEqual(result, expected)
        self.assertEqual(result, coverage_bounds(reversed(rows), -500, 500))
        for key in ("accepted_mean_bps", "post_stratified_mean_bps", "lower_bps", "upper_bps"):
            self.assertIsInstance(result[key], Fraction)
        self.assertEqual(json.loads(json.dumps(demo(), allow_nan=False)),
                         dict(expected, floor_bps=-500, ceiling_bps=500))

    def test_all_or_one_group_missing(self):
        absent = Stratum("absent", 2, 0, 0)
        present = Stratum("present", 1, 1, 20)
        for rows, mean, low, high in [
            ([absent], None, -7, 10),
            ([absent, present], 20, 2, Fraction(40, 3)),
            ([present, absent], 20, 2, Fraction(40, 3)),
        ]:
            with self.subTest(rows=rows):
                value = coverage_bounds(rows, -7, 10)
                self.assertIsNone(value["post_stratified_mean_bps"])
                self.assertEqual(value["accepted_mean_bps"], mean)
                self.assertEqual((value["lower_bps"], value["upper_bps"]), (low, high))
                self.assertEqual(value["missing"], 2)

    def test_fully_observed_roster_ignores_missing_outcome_limits(self):
        rows = [Stratum("A", 1, 1, -100), Stratum("B", 2, 2, 101)]
        result = coverage_bounds(rows, 0, 0)
        self.assertEqual(result["missing"], 0)
        for key in ("accepted_mean_bps", "post_stratified_mean_bps", "lower_bps", "upper_bps"):
            self.assertEqual(result[key], Fraction(1, 3))

    def test_fractional_inputs_and_fixed_missing_value(self):
        rows = [Stratum("A", 3, 2, Decimal("-0.1")), Stratum("B", 1, 1, 0.1)]
        result = coverage_bounds(rows, Fraction(-1, 3), Fraction(-1, 3))
        self.assertEqual(result["accepted_mean_bps"], 0)
        self.assertEqual(result["post_stratified_mean_bps"], Fraction(-1, 80))
        self.assertEqual(result["lower_bps"], Fraction(-1, 12))
        self.assertEqual(result["upper_bps"], result["lower_bps"])

    def test_bad_rosters(self):
        valid = Stratum("A", 2, 1, 10)
        bad = [[], [valid, valid], [valid, Stratum(" A ", 1, 0, 0)],
               [Stratum(" ", 1, 1, 1)], [Stratum(None, 1, 1, 1)]]
        for n, k, subtotal in [(0, 0, 0), (-1, 0, 0), (2, -1, 0), (2, 3, 1), (2, 0, 1),
                               (2.5, 2, 0), (2, 1.5, 0), (True, 1, 0), (2, False, 0)]:
            bad.append([Stratum("A", n, k, subtotal)])
        for rows in bad:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                coverage_bounds(rows, -1, 1)

    def test_bad_numeric_values_and_reversed_bounds(self):
        for bad in [None, "3", True, float("nan"), float("inf"), Decimal("-Infinity")]:
            for total, low, high in [(bad, -1, 1), (1, bad, 1), (1, -1, bad)]:
                with self.subTest(total=total, low=low, high=high), self.assertRaises(ValueError):
                    coverage_bounds([Stratum("A", 2, 1, total)], low, high)
        with self.assertRaises(ValueError):
            coverage_bounds([Stratum("A", 2, 1, 1)], 2, 1)
