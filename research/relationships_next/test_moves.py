"""Offline regressions. The private panel is never required for these unit tests."""
import json
import unittest
from unittest.mock import Mock

import numpy as np

if __package__:
    from . import moves
else:
    import moves


class Features(unittest.TestCase):
    def test_ewma_is_lagged_seeded_and_never_restarted(self):
        a = np.array([[2., 12.], [9., 3.], [100., 100.], [50., 50.]])
        y = moves.exponential_mean(a)
        self.assertTrue(np.isnan(y[0]).all())
        np.testing.assert_allclose(y[1], a[0])
        np.testing.assert_allclose(y[2], .94*a[0] + .06*a[1])
        np.testing.assert_allclose(y[3], .94**2*a[0] + .06*.94*a[1] + .06*a[2])
        a[-1] *= 900
        np.testing.assert_array_equal(y, moves.exponential_mean(a))

    def test_previous_sessions_only(self):
        rng = np.random.default_rng(789)
        raw = rng.normal(size=(101, 4))
        spy = rng.normal(size=(101, 1))
        z = moves.normalize(raw, 65)
        x = moves.design(z, spy)
        np.testing.assert_allclose(abs(z[:65]).mean(axis=0), 1)
        self.assertTrue(np.isnan(x[21, 1, 3]))
        for d in [22, 65, 100]:
            for i in range(4):
                others = np.delete(z, i, axis=1)
                expect = [
                    1, *[np.abs(z[d-w:d, i]).mean() for w in (1, 5, 22)], z[d-1, i],
                    *[np.abs(spy[d-w:d]).mean() for w in (1, 5, 22)], spy[d-1, 0],
                    *[np.abs(others[d-w:d]).mean() for w in (1, 5, 22)],
                ]
                np.testing.assert_allclose(x[d, i], expect, atol=1e-12)

    def test_holdout_cannot_affect_scaling_flags_or_first_prediction(self):
        rng = np.random.default_rng(111)
        raw = rng.normal(size=(151, 5))
        spy = rng.normal(size=(151, 1))
        train, test = np.arange(22, 99), np.arange(99, 151)
        outcomes = []
        for multiplier in [1, 100]:
            stocks, market = raw.copy(), spy.copy()
            stocks[99:] *= multiplier
            market[99:] *= multiplier
            z = moves.normalize(stocks, 99)
            x = moves.design(z, market)
            shock, hit = moves.flags(z, x[:, :, 9], train)
            outcomes.append((x[22:100], shock[22:100], hit[22:99],
                             moves.predict(x, abs(z), train, test)[0]))
        for a, b in zip(*outcomes, strict=True):
            np.testing.assert_array_equal(a, b)

    def test_excludes_self_and_filters_constant_panel(self):
        raw = np.array([[1., 2., -3.], [9999., 2., -3.]])
        np.testing.assert_allclose(moves.others(raw)[:, 0], [2.5, 2.5])
        with self.assertRaises(ValueError):
            moves.normalize(np.array([[1., 0.], [2., 4.]]), 1)
        with self.assertRaises(ValueError):
            moves.others(raw[:, :1])

    def test_shock_ties_and_negative_tail(self):
        # 90th percentile is 9. A shock can tie its threshold, a target must exceed it.
        peer = np.arange(11., dtype=float)[:, None]
        target = -peer
        shock, hit = moves.flags(target, peer, np.arange(11))
        self.assertEqual(np.flatnonzero(shock).tolist(), [9, 10])
        self.assertEqual(np.flatnonzero(hit).tolist(), [10])
        counts = moves.counts(shock, hit, target)
        self.assertEqual((counts["n"], counts["up"], counts["downRate"]), (2, 0, 50))
        self.assertIsNone(moves.counts(np.zeros_like(shock), hit, target)["rate"])

    def test_fit_is_separate_for_each_stock(self):
        x = np.ones((25, 2, 2))
        x[:, :, 1] = np.arange(25)[:, None]
        y = 5 + x[:, :, 1] * np.array([2., -3.])
        y[20:] = 1000
        forecast = moves.predict(x, y, np.arange(20), np.arange(20, 25))
        np.testing.assert_allclose(forecast[[0, -1]], [[45., -55.], [53., -67.]])


class Comparisons(unittest.TestCase):
    def test_date_omission_removes_both_groups_on_the_same_date(self):
        shock = np.array([[1, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0]], dtype=bool)
        hit = np.array([[1, 1, 0], [1, 0, 0], [0, 0, 0], [1, 0, 1]], dtype=bool)
        expected = []
        for omit in [0, 2, 3]:
            mask = np.delete(shock, omit, axis=0)
            outcomes = np.delete(hit, omit, axis=0)
            expected.append(100 * (outcomes[mask].mean() - outcomes[~mask].mean()))
        np.testing.assert_allclose(moves.leave_one_out(shock, hit),
                                   [min(expected), max(expected)], atol=1e-6)
        with self.assertRaises(ValueError):
            moves.leave_one_out(shock[:2], hit[:2])

    def test_bootstrap_resamples_whole_days_wraps_and_truncates(self):
        for n in (40, 58, 690):
            series = np.arange(n, dtype=float) ** 2
            starts = moves.draw_starts(n)[:15]
            starts[0] = n - 2
            sampled = ((starts[..., None] + np.arange(20)) % n).reshape(len(starts), -1)[:, :n]
            actual = moves.resample_total(series, starts)
            np.testing.assert_allclose(actual, series[sampled].sum(axis=1))

    def test_pooled_gain_differs_from_average_percentage(self):
        starts = moves.draw_starts(60)[:30]
        base = np.tile([4., 1.], (60, 1))
        test = np.tile([2., 2.], (60, 1))
        score = moves.score(base, test, starts, ["X", "Y"])
        self.assertEqual((score["low"], score["high"], score["gain"]), (20, 20, 20))
        self.assertEqual(score["thirds"], [20] * 3)
        self.assertEqual(score["wins"], 1)
        self.assertEqual([r["gain"] for r in score["byStock"]], [50, -100])
        with self.assertRaises(ValueError):
            moves.improvement(0, 10)

    def test_gap_excludes_draws_with_no_exposed_ticker(self):
        shock = np.zeros((40, 2), dtype=bool)
        shock[0, 0] = True
        hit = shock.copy()
        starts = np.array([[0, 20], [1, 1], [20, 0]])
        stats = moves.gap_interval(shock, hit, starts)
        self.assertEqual(stats, {"value": 100., "low": 100., "high": 100., "validDraws": 2})

    def test_only_pinned_input_is_accepted(self):
        source = Mock()
        source.read_bytes.return_value = b'{"rows":[]}'
        with self.assertRaisesRegex(ValueError, "Study 51"):
            moves.read_panel(source)

    def test_published_figures_and_accounting(self):
        results = json.loads(moves.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual([m["key"] for m in results["models"]], ["constant", "own", "spy", "peers"])
        own = results["models"][1]
        self.assertEqual(own["magnitude"]["wins"], 31)
        self.assertAlmostEqual(own["magnitude"]["gain"], 5.265, places=3)
        self.assertAlmostEqual(own["signed"]["gain"], -1.725, places=3)
        ewma = results["ewma"]
        self.assertEqual(ewma["decay"], .94)
        relative = 100 * (1 - (100 - own["magnitude"]["gain"]) / (100 - ewma["gain"]))
        self.assertAlmostEqual(ewma["ownVsEwma"]["gain"], relative, places=5)
        self.assertEqual(ewma["ownVsEwma"]["wins"], 18)
        for model in results["models"]:
            for key in ("signed", "magnitude"):
                scores = model[key]
                self.assertEqual(len(set(t["ticker"] for t in scores["byStock"])), 36)
                self.assertEqual(sum(t["gain"] > 0 for t in scores["byStock"]), scores["wins"])
        tail = results["tail"]
        self.assertEqual((tail["shock"]["n"], tail["shock"]["dates"]), (1072, 35))
        self.assertEqual((tail["shock"]["hits"], tail["other"]["hits"]), (239, 1780))
        for key in ("shock", "other"):
            group = tail[key]
            self.assertEqual(group["hits"], group["up"] + group["down"])
            for field in ("n", "dates", "hits", "up", "down"):
                self.assertEqual(group[field], sum(part[key][field] for part in tail["thirds"]))
        self.assertEqual(tail["shock"]["n"] + tail["other"]["n"], 36 * 690)
        self.assertLess(tail["leaveOneOut"][0], tail["gap"]["value"])
        self.assertGreater(tail["leaveOneOut"][1], tail["gap"]["value"])
        self.assertLess(tail["brier"]["low"], 0)
        self.assertGreater(tail["brier"]["high"], 0)


if __name__ == "__main__":
    unittest.main()
