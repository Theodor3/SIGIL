"""Synthetic comparisons of equal-event and equal-shock means."""
from fractions import Fraction
from itertools import permutations
import json
import unittest

from research.offline.cluster_weights import Event, cluster_weights, demo


class ClusterWeights(unittest.TestCase):
    def test_three_shocks_reverse_sign(self):
        self.assertEqual(json.loads(json.dumps(demo(), allow_nan=False)), dict(
            n_events=10, n_clusters=3, observed_events=10, complete_clusters=3,
            row_mean_bps=20, equal_shock_mean_bps=-50, exploratory_only=True))

    def test_mixed_outcomes_per_shock_and_duplicate_order(self):
        first = Event("1", "A", 10)
        rows = [first, Event("2", "A", -3), Event("3", "B", -8), first]
        for order in permutations(rows):
            value = cluster_weights(iter(order))
            self.assertEqual(value, dict(n_events=3, n_clusters=2, observed_events=3,
                                         complete_clusters=2, row_mean_bps=Fraction(-1, 3),
                                         equal_shock_mean_bps=Fraction(-9, 4), exploratory_only=True))
            self.assertIsInstance(value["equal_shock_mean_bps"], Fraction)

    def test_balanced_groups_and_zero_returns(self):
        rows = [Event(str(i), str(i), x) for i, x in enumerate([0, 0, 3, Fraction(-1, 2)])]
        value = cluster_weights(rows)
        self.assertEqual(value["row_mean_bps"], Fraction(5, 8))
        self.assertEqual(value["equal_shock_mean_bps"], Fraction(5, 8))
        self.assertEqual(value["complete_clusters"], 4)
        self.assertTrue(value["exploratory_only"])

    def test_missing_outcomes_do_not_shrink_denominators(self):
        missing = Event("1", "A", None)
        for rows, counts in [
            ([], (0, 0, 0, 0)),
            ([missing, missing], (1, 1, 0, 0)),
            ([missing, Event("2", "A", 0), Event("3", "B", -8)], (3, 2, 2, 1)),
            ([missing, Event("2", "B", None)], (2, 2, 0, 0)),
        ]:
            with self.subTest(rows=rows):
                result = cluster_weights(rows)
                self.assertEqual((result["n_events"], result["n_clusters"],
                                  result["observed_events"], result["complete_clusters"]), counts)
                self.assertIsNone(result["row_mean_bps"])
                self.assertIsNone(result["equal_shock_mean_bps"])

    def test_conflict_order_does_not_pick_a_winner(self):
        first = Event("1", "A", 0)
        for other in [Event("1", "B", 0), Event("1", "A", 1), Event("1", "A", None)]:
            for order in [(first, other), (other, first)]:
                with self.subTest(order=order), self.assertRaises(ValueError):
                    cluster_weights(order)

    def test_invalid_identity_or_value(self):
        for bad in [Event("", "A", 0), Event("1", " ", 0), Event(None, "A", 0),
                    Event("1", " A", 1), Event("1", "A", True), Event("1", "A", float("nan"))]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                cluster_weights([bad])
