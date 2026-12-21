"""Run with python -I -B -S tests/test_shift15_15.py."""
from pathlib import Path
import runpy
import unittest

module = Path(__file__).resolve().parents[1] / "research/offline/shift15_15.py"
guidance_asof = runpy.run_path(str(module))["guidance_asof"]
ROWS = [
    ("A", "U1", 1, 6, 10),
    ("A", "U1", 2, 9, 12),
    ("A", "U1", 3, 10, 14),
    ("A", "U1", 1, 11, 10),
    ("A", "U2", 4, 8, 99),
]


def select(rows, cutoff=12):
    return guidance_asof(rows, "A", "U1", actual_start=10, cutoff=cutoff)


class GuidanceTest(unittest.TestCase):
    def test_cutoff_and_start(self):
        self.assertEqual(select(ROWS), (2, 12))
        self.assertEqual(select(ROWS, 8), (1, 10))
        self.assertEqual(select(ROWS, 9), (2, 12))
        self.assertIsNone(select(ROWS, 5))

    def test_scope_replay_and_order(self):
        rows = ROWS + [("B", "U1", 5, 6, 99), ("A", "U1", 1, 9, 10)]
        self.assertEqual(select(rows + rows), (2, 12))
        self.assertEqual(select(reversed(rows)), (2, 12))

    def test_withdrawal_and_conflict(self):
        rows = ROWS + [("A", "U1", 4, 8, None)]
        self.assertEqual(select(rows), (4, None))
        rows.append(("A", "U1", 4, 9, 16))
        self.assertEqual(select(rows, 8), (4, None))
        for tape in (rows, reversed(rows)):
            with self.assertRaisesRegex(ValueError, "^conflicting_guidance$"):
                select(tape)
        rows.append(("A", "U1", 5, 9, 17))
        self.assertEqual(select(rows), (5, 17))
        self.assertEqual(select(reversed(rows)), (5, 17))

    def test_integer_clock(self):
        for bad in (True, 9.0, None):
            with self.assertRaises(ValueError):
                select([], bad)
            with self.assertRaises(ValueError):
                guidance_asof([], "A", "U1", actual_start=bad, cutoff=12)
            with self.assertRaises(ValueError):
                select([("A", "U1", 1, bad, 0)])
            self.assertIsNone(select([("B", "U1", 1, bad, 0)]))

    def test_validate_only_visible_revisions(self):
        for rev in (False, True, 0, -1, 2.0):
            rows = ROWS + [("A", "U1", rev, 9, 0)]
            self.assertEqual(select(rows, 8), (1, 10))
            with self.assertRaises(ValueError):
                select(rows)


if __name__ == "__main__":
    unittest.main()
