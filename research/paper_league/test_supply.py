"""Deterministic local tests for issuer dates, information sets and residuals."""
from datetime import date, timedelta
import json
import unittest

import numpy as np

from research.paper_league import strategies, supply


def panel():
    stamp, dates = date(2026, 12, 24), []
    while len(dates) < 127:
        if stamp.weekday() < 5:
            dates.append(stamp.isoformat())
        stamp -= timedelta(days=1)
    names = sorted(strategies._roster())
    changes = np.random.default_rng(1092).normal(0, 0.01, (126, 37))
    changes[-5:] *= .02
    return dates[::-1], names, changes


def prices(changes):
    return 100*np.cumprod(np.vstack((np.ones(changes.shape[1]), 1+changes)), axis=0)


class SupplierSignal(unittest.TestCase):
    def test_disclosures_match_sources_coverage_and_one_direction(self):
        edges = [(a, b) for _, a, b in supply.LINKS]
        self.assertEqual(len(set(edges)), 19)
        self.assertEqual(len({b for a, b in edges}), 12)
        self.assertTrue(all(a != b and (b, a) not in edges for a, b in edges))
        for d, a, b in supply.LINKS:
            self.assertEqual(date.fromisoformat(d).isoformat(), d)
            self.assertIn(a, strategies._roster())
            self.assertIn(b, strategies._roster())

    def test_first_usable_day_is_after_disclosure_even_with_late_decision(self):
        dates, names, changes = panel()
        index = names.index("SLB")
        self.assertIn("2026-12-15", dates)
        end = dates.index("2026-12-15")
        prior = date.fromisoformat(dates[0])
        while len(dates) < 127 + 124-end:
            prior -= timedelta(days=1)
            if prior.weekday() < 5:
                dates.insert(0, prior.isoformat())
        dates = dates[:127]
        self.assertEqual(dates[-3], "2026-12-15")
        for offset in (-4, -3, -2):
            shock = changes.copy()
            shock[offset, index] = .12
            scores = supply.signal(dates, names, prices(shock), {})
            self.assertIn("CVX", scores)
            self.assertEqual("XOM" in scores, offset == -2)
        dates = dates[:-2]
        shifts = changes.copy()
        shifts[-3, index] = .12
        # Short history must not be rescued by subsequent dates or bars.
        with self.assertRaises(ValueError):
            supply.signal(dates, names, prices(shifts), {})

    def test_no_shocks_and_zero_scores(self):
        d, n, r = panel()
        self.assertEqual(supply.signal(d, n, prices(r), {}), {})
        self.assertIn("No qualifying", supply.explain(d, n, prices(r), {}))

    def test_latest_sign_dilution_and_decay(self):
        d, n, r = panel()
        c = n.index("NVDA")
        r[-5, c], r[-4, c] = .16, -.14
        scores, hits, counts = supply._evaluate(d, n, prices(r))
        self.assertEqual(set(scores), {"AMZN", "MSFT", "ORCL"})
        self.assertEqual(len(hits), 3)
        self.assertTrue(all(h.date == d[-4] and h.z < -3 for h in hits))
        self.assertEqual(counts["AMZN"], 3)
        self.assertEqual(counts["MSFT"], 2)
        self.assertAlmostEqual(scores["AMZN"], -.5/3)
        self.assertAlmostEqual(scores["MSFT"], -.5/2)
        self.assertAlmostEqual(scores["ORCL"], -.5/2)
        self.assertIn("NVDA", supply.explain(d, n, prices(r), {}))

    def test_outside_window_expires_and_conflicting_signals_cancel(self):
        d, n, r = panel()
        r[-6, n.index("AVGO")] = .12
        r[-1, n.index("AMD")] = .16
        r[-1, n.index("NVDA")] = -.16
        scores = supply.signal(d, n, prices(r), {})
        self.assertNotIn("AAPL", scores)
        self.assertEqual(scores["MSFT"], 0)
        self.assertEqual(scores["ORCL"], 0)

    def test_held_out_returns_excluded_from_fit_and_peer_common_move_removed(self):
        rng = np.random.default_rng(90)
        m, p, b, e = rng.normal(size=(4, 126))
        x = np.column_stack([np.ones(len(m)), m, p, b])
        y = .008 + x[:, 1:] @ np.array([.7, 1.29, -.9]) + .003*e
        u, v = x[:-5], x[-5:]
        beta = np.linalg.lstsq(u, y[:-5], rcond=None)[0]
        se = np.sqrt(np.sum((u@beta-y[:-5])**2)/117)
        h = np.diag(v @ np.linalg.inv(u.T@u) @ v.T)
        predicted = (y[-5:] - v@beta)/(se*np.sqrt(1+h))
        actual = supply._surprises(y, m, p, b)
        np.testing.assert_allclose(actual, predicted, atol=1e-10)
        y[-1] += 100
        np.testing.assert_allclose(actual[:-1], supply._surprises(y, m, p, b)[:-1])
        # A shared peer move of this size should not generate a directional opinion.
        p[-1] += 30
        y[-1] = np.array([1., m[-1], p[-1], b[-1]]) @ beta
        self.assertAlmostEqual(supply._surprises(y, m, p, b)[-1], 0., places=9)
        self.assertIsNone(supply._surprises(y, m, m, b))

    def test_causal_recent_window_and_reordering(self):
        d, n, r = panel()
        r[-1, n.index("GE")] = .15
        p = prices(r)
        before = p.copy()
        out = supply.signal(d, n, p, {})
        self.assertEqual(set(out), {"BA"})
        self.assertAlmostEqual(out["BA"], .25)
        altered = np.vstack((np.ones((1, 37)), p))
        earlier = (date.fromisoformat(d[0])-timedelta(days=1)).isoformat()
        self.assertEqual(out, supply.signal([earlier]+d, n, altered, {"future": 1}))
        reverse = np.column_stack((p[:, :-1][:, ::-1], p[:, -1]))
        self.assertEqual(out, supply.signal(d, n[::-1], reverse, {}))
        np.testing.assert_array_equal(before, p)
        json.dumps(out, allow_nan=False)

    def test_stale_nonfinite_unordered_and_misaligned_input(self):
        d, n, r = panel()
        p = prices(r)
        for dates, symbols, px in ((d[:-1], n, p[:-1]), (d[::-1], n, p),
                                   (d, n, p[:, :-1]), (d, [n[0]]*36, p),
                                   (d, n, p * np.nan)):
            with self.assertRaises(ValueError):
                supply.signal(dates, symbols, px, {})
        p[-4:, 1] = 1
        with self.assertRaises(ValueError):
            supply.signal(d, n, p, {})

