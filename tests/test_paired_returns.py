from fractions import Fraction
from itertools import product
import unittest

from research.offline.paired_returns import Bounds, bounds, coverage


class PairedReturns(unittest.TestCase):
    def test_missing_returns_can_change_sign(self):
        result = bounds(list("ABCD"), {"A": 7, "B": 2}, {"A": 0, "C": 1}, -5, 5)
        self.assertEqual(result, Bounds(1, 7, -3, 7))
        possible = {Fraction(7 + 2 - b + c - 1 + d - e, 4)
                    for b, c, d, e in product(range(-5, 6), repeat=4)}
        self.assertEqual(possible, {Fraction(i, 4) for i in range(-12, 29)})

    def test_two_missing_marks_do_not_imply_identical_exposure(self):
        self.assertEqual(bounds(["A"], {}, {}, -5, 5), Bounds(0, None, -10, 10))
        self.assertEqual(bounds(["A"], {}, {}, -5, 5, identical=["A"]), Bounds(0, None, 0, 0))
        with self.assertRaises(ValueError):
            bounds(["A"], {"A": 0}, {}, -5, 5, identical=["A"])

    def test_against_enumerated_completions(self):
        # Independent oracle: replace every unknown leg, compare all possible means.
        for legs in product((None, -2, 0, 3), repeat=4):
            left = dict(zip("AB", legs[::2]))
            right = dict(zip("AB", legs[1::2]))
            possible = [Fraction(a - b + c - d, 2)
                        for a, b, c, d in product(*[
                            (-1, 0, 1, 2) if x is None else (x,) for x in legs])]
            result = bounds(["A", "B"], left, right, -1, 2)
            self.assertEqual((result.lower, result.upper), (min(possible), max(possible)))

    def test_fail_closed_on_invalid_identity_or_input(self):
        for roster in [[], "AB", [1, 1], [True], [" "], [0]]:
            with self.assertRaises(ValueError):
                bounds(roster, {}, {}, -1, 1)
        for returns in [{2: 1}, {True: 1}, {1: False}, {1: 0.1}]:
            with self.assertRaises(ValueError):
                bounds([1], returns, {}, -1, 1)
        with self.assertRaises(ValueError):
            bounds([1], {}, {}, 1, -1)

    def test_identity_overlap_against_independent_bit_masks(self):
        names = ["Rose", "Fern", "Rosie", "?", "Ash", "Ivy",
                 "Rosa", "Ivy", "Ash", "?", "Rose", "Rose2"]
        ids = [1, 2, 1, None, 4, 2, 1, 3, 4, None, 3, 3]
        providers = "AAAAAABBBBBB"
        aliases = {(p, name): i for p, name, i in zip(providers, names, ids) if i}
        for mask in product((0, 1), repeat=len(names)):
            flags = [0] * 5
            unknown = set()
            observed = {"A": [], "B": []}
            for active, p, name, key in zip(mask, providers, names, ids):
                if active:
                    observed[p].append(name)
                    if key is None:
                        unknown.add((p, name))
                    else:
                        flags[key] |= 1 if p == "A" else 2
            expected = [{i for i in (1, 2, 3) if flags[i] == flag} for flag in (3, 1, 2, 0)]
            a, b = observed["A"], observed["B"]
            for x, y in [(a, b), (a[::-1] + a, b + b[::-1])]:
                got = coverage([1, 2, 3], aliases, x, y)
                self.assertEqual([got.paired, got.left_only, got.right_only, got.neither], expected)
                self.assertEqual(got.outside, {4} if flags[4] else set())
                self.assertEqual(got.unknown, unknown)
