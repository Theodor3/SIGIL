"""Study-risk controls. Deterministic synthetic inputs only, no price feeds."""
import json
from math import fsum
import unittest

import numpy as np

from research.paper_league import study_signals as study
from research.paper_league.test_strategies import fixture


class StudySignals(unittest.TestCase):
    def test_budget_determinism_input_order_and_exact_history(self):
        days, names, close = fixture()
        original = close.copy()
        result = study.propose(days, names, close)
        self.assertEqual(result["version"], "study-risk-v1")
        self.assertEqual(result["asof"], days[-1])
        self.assertEqual(result["studies"], [51,52,53,54])
        self.assertEqual(set(result["weights"]), set(names))
        self.assertAlmostEqual(fsum(result["weights"].values()), 1)
        self.assertTrue(all(0 < w <= 2/36 for w in result["weights"].values()))
        self.assertAlmostEqual(fsum(r["riskSharePct"] for r in result["decisions"]), 100)
        self.assertEqual(len(result["decisions"]), 36)
        self.assertEqual(result["forecast"]["sessions"], 63)
        self.assertEqual(json.loads(json.dumps(result, allow_nan=False)), result)
        np.testing.assert_array_equal(close, original)
        self.assertEqual(result, study.propose(days[-127:], names, close[-127:]))
        shuffled = np.column_stack((close[:, :-1][:, ::-1], close[:, -1]))
        self.assertEqual(result, study.propose(days, names[::-1], shuffled))

    def test_no_target_in_own_forecast(self):
        x = np.random.default_rng(410).uniform(.01, 1, (126, 4))
        fast, slow = study._forecasts(x)
        for j in (0, 17, 62, 63):
            end = 63 + j
            expected = x[0]
            for value in x[1:end]:
                expected = .94 * expected + .06 * value
            np.testing.assert_allclose(fast[j], expected)
            np.testing.assert_allclose(slow[j], x[end-63:end].mean(axis=0))
        changed = x.copy()
        changed[80:] *= 20
        for left, right in zip(study._forecasts(changed), (fast,slow)):
            np.testing.assert_array_equal(left[:18], right[:18])
            self.assertFalse(np.array_equal(left[18], right[18]))

    def test_blend_uses_only_realized_errors_and_scores_changes(self):
        x = np.ones((126, 2))
        x[63:] *= 3
        move, ewma, baseline, stat = study._blend(x)
        # The first forecast misses by 2. EWMA misses then shrink at .94,
        # whereas the mean adapts by 1/63 of the gap for each observed day.
        f = sum((2 * .94 ** i)**2 for i in range(63)) / 63
        b = sum((2 * (63 - i)/63)**2 for i in range(63)) / 63
        self.assertAlmostEqual(stat["ewmaLoss"], f)
        self.assertAlmostEqual(stat["baselineLoss"], b)
        self.assertAlmostEqual(stat["skillPct"], 100*(1-f/b))
        self.assertAlmostEqual(stat["ewmaShare"], b/(f+b))
        self.assertGreater(stat["ewmaShare"], .5)
        np.testing.assert_allclose(ewma, 3-2*.94**63)
        np.testing.assert_allclose(baseline, 3)
        np.testing.assert_allclose(move, (b*ewma+f*baseline)/(f+b))
        flat = study._blend(np.ones((126,2)))[-1]
        self.assertEqual(flat["ewmaShare"], .5)
        self.assertIsNone(flat["skillPct"])

    def test_dependence_changes_sizing_before_cap(self):
        corr = np.eye(36)
        corr[0,1] = corr[1,0] = 1
        weights, shares, equal, weighted = study._parity(corr, np.ones(36))
        self.assertLess(weights[0], weights[2])
        self.assertAlmostEqual(weights[0]/weights[2], 1/np.sqrt(1.5))
        np.testing.assert_allclose(shares, 100/36, atol=1e-8)
        covariance = (corr + np.eye(36))/2
        self.assertAlmostEqual(weighted, np.sqrt(weights @ covariance @ weights))
        self.assertAlmostEqual(equal, np.sqrt(covariance.mean()))

    def test_caps_and_costless_inverse_size_reference(self):
        move = np.ones(36)
        move[0] = .000001
        weights, shares, _, _ = study._parity(np.ones((36,36)), move)
        self.assertAlmostEqual(weights[0], 2/36)
        np.testing.assert_allclose(weights[1:], (1-2/36)/35)
        self.assertAlmostEqual(shares.sum(), 100)
        self.assertLess(shares[0], shares[1])
        move = np.linspace(1, 1.5, 36)
        actual = study._parity(np.eye(36), move)[0]
        np.testing.assert_allclose(actual, 1/move/(1/move).sum())

    def test_peer_shock_excludes_focal_stock(self):
        days, names, close = fixture(127)
        # A quiet group and one very large focal move should flag only peers.
        close[-1] = close[-2]
        close[-1,0] *= 4
        result = study.propose(days, names, close)
        flags = {r["ticker"]: r["peerShock"] for r in result["decisions"]}
        self.assertFalse(flags[names[0]])
        self.assertEqual(result["risk"]["peerShockCount"], 35)
        self.assertEqual(sum(flags.values()), 35)
        self.assertAlmostEqual(sum(result["weights"].values()), 1)

    def test_oil_diagnostic_uses_training_betas_and_cannot_change_weights(self):
        days, names, close = fixture(127)
        daily = close[1:] / close[:-1] - 1
        x = daily[:, -1]
        e = np.mean([daily[:,names.index(n)] for n in ["COP","OXY","SLB"]], axis=0)
        y = np.column_stack([daily[:,names.index(n)] for n in ["XOM","CVX"]])
        design = np.column_stack([np.ones(126),x,e])
        beta = np.linalg.lstsq(design[:63], y[:63], rcond=None)[0]
        expected = np.corrcoef((y[63:] - design[63:] @ beta).T)[0,1]
        original = study.propose(days,names,close)
        self.assertAlmostEqual(original["risk"]["oilResidualCorrelation"], expected)
        self.assertAlmostEqual(original["risk"]["oilCorrelation"], np.corrcoef(y[63:].T)[0,1])
        close[:, -1] = close[:, names.index("CVX")]
        revised = study.propose(days,names,close)
        self.assertIsNone(revised["risk"]["oilResidualCorrelation"])
        self.assertEqual(revised["weights"], original["weights"])

    def test_sign_flip_has_no_directional_effect(self):
        days, names, close = fixture(127)
        returns = close[1:] / close[:-1] - 1
        opposite = np.vstack([close[0], close[0] * (1-returns).cumprod(axis=0)])
        left = study.propose(days,names,close)
        right = study.propose(days,names,opposite)
        for symbol in names:
            self.assertAlmostEqual(left["weights"][symbol], right["weights"][symbol])

    def test_reject_short_bad_or_stale_history(self):
        days, names, close = fixture(127)
        with self.assertRaises(ValueError):
            study.propose(days[1:],names,close[1:])
        with self.assertRaises(ValueError):
            study.propose(days,names,close[:,:-1])
        for value in (np.nan,np.inf,0,-1):
            panel = close.copy()
            panel[20,0] = value
            with self.assertRaises(ValueError):
                study.propose(days,names,panel)
        for segment in (slice(-4,None),slice(0,64)):
            panel = close.copy()
            panel[segment,0] = 10
            with self.assertRaises(ValueError):
                study.propose(days,names,panel)


if __name__ == "__main__":
    unittest.main()
