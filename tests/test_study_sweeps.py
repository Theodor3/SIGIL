"""Exhaustive small-grid comparisons with independent reference calculations."""
from fractions import Fraction
from itertools import permutations, product
import unittest

from research.offline.estimate_gate import Estimate, Numbers, Target, pick_estimate
from research.offline.paired_returns import Bounds, bounds
from research.offline.quote_replay import Tick, prior_close, snapshot


def reference_close(rows, t):
    for close in (120, 60, 0):
        times = [s for c, s, _ in rows if c == close and c < t and s < t]
        if times:
            values = {v for c, s, v in rows if c == close and s == max(times)}
            return values.pop() if len(values) == 1 else "conflict"
    return None


def reference_quote(rows, t):
    if any(row.at > row.received for row in rows if row.received < t):
        return False
    prices = []
    for side in ("bid", "ask"):
        pool = [row for row in rows if row.received < t and row.side == side]
        if not pool:
            return False
        source = max(row.at for row in pool)
        seen = max(row.received for row in pool if row.at == source)
        values = [row.price for row in pool if row.at == source and row.received == seen]
        if t - source > 5 or len(set(values)) > 1 or any(type(v) is not int or v < 1 for v in values):
            return False
        prices.append(values[0])
    return prices[0] < prices[1]


class StudySweeps(unittest.TestCase):
    def test_bar_revisions(self):
        cutoffs = (0, 1, 5, 59, 60, 61, 62, 119, 120, 121, 122, 123, 124, 125, 181, 182)
        for lags in product((0, 1, 60, 61), repeat=3):
            base = [(60*i, 60*i + d, 100+i) for i, d in enumerate(lags)]
            extras = [(0, 124, 999), base[1], (60, base[1][1], 888), (60, 122, 333)]
            for extra, t in product(extras, cutoffs):
                rows = base + [extra]
                expected = reference_close(rows, t)
                for order in permutations(rows):
                    if expected == "conflict":
                        with self.assertRaisesRegex(ValueError, "conflicting close"):
                            prior_close(order, t)
                    else:
                        self.assertEqual(prior_close(order, t), expected, (order, t))

    def test_side_updates(self):
        for bid, ask in product((None, 0, 99, 100, 101, True), repeat=2):
            for b, a in product((4, 5, 8, 9), repeat=2):
                extras = [Tick("bid", 3, 9, 103), Tick("ask", 9, 10, None),
                          Tick("bid", b, b, 99), Tick("ask", 8, 9, 102),
                          Tick("bid", 10, 9, 98), Tick("ask", 15, 12, 5)]
                for tick, t in product(extras, (9, 10, 11, 12)):
                    tape = [Tick("bid", b, b, bid), Tick("ask", a, a, ask), tick]
                    expected = reference_quote(tape, t)
                    for order in permutations(tape):
                        if tick.at > tick.received and tick.received < t:
                            with self.assertRaisesRegex(ValueError, "Invalid visible tick"):
                                snapshot(order, t, start=0, max_age=5)
                        else:
                            actual, _ = snapshot(order, t, start=0, max_age=5)
                            self.assertEqual(actual is not None, expected, (order, t))

    def test_three_slot_bounds(self):
        for legs in product((None, -2, 0, 3), repeat=6):
            a, b = legs[::2], legs[1::2]
            complete = [x-y for x, y in zip(a, b) if None not in (x, y)]
            mean = Fraction(sum(complete), len(complete)) if complete else None
            choices = [(-1, 0, 1, 2) if x is None else (x,) for x in legs]
            sums = [sum(z[::2]) - sum(z[1::2]) for z in product(*choices)]
            expected = Bounds(len(complete), mean, Fraction(min(sums), 3), Fraction(max(sums), 3))
            for omit in (True, False):
                left, right = ({k: v for k, v in zip("ABC", xs) if v is not None or not omit}
                               for xs in (a, b))
                self.assertEqual(bounds(list("ABC"), left, right, -1, 2), expected, legs)

    def test_forecast_receipts(self):
        target = Target("X", "2026-06-30")
        times = [None, 55, 57, 58, 59, 60, 61]
        for p, s, rev, x in product(times, times, [1, 2, 3], [None, 0, -2, 8]):
            raw = [(1, 44, 56, 8), (2, 50, 51, 0), (rev, p, s, x)]
            rows = [Estimate(target, r, at, rec, None if v is None else Numbers(v, 1))
                    for r, at, rec, v in raw]
            for t in range(55, 62):
                for version in (3, 2, 1):
                    hits = {v for r, at, rec, v in raw
                            if r == version and None not in (at, rec) and at <= rec <= t}
                    if hits:
                        break
                expected = hits.pop() if len(hits) == 1 else None
                for order in permutations(rows):
                    value, _ = pick_estimate(target, order, close=t, release=65)
                    self.assertEqual(value.eps if value is not None else None, expected, (order, t))
