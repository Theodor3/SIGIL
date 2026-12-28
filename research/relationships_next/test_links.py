"""Independent alignment, mapping and public aggregate checks for Studies 53/55."""
import json
import unittest

import numpy as np

if __package__:
    from . import links
else:
    import links


class PairTests(unittest.TestCase):
    def test_exposures_are_frozen_at_cut(self):
        rng = np.random.default_rng(5553)
        spy, energy = rng.normal(size=(2, 90))
        xy = np.column_stack([1 + spy - 2 * energy, 5 - 3 * spy + energy])
        xy[60:] += [10, -20]
        later = links.residuals(xy, [spy, energy], 60)
        np.testing.assert_allclose(later, np.tile([10, -20], (30, 1)), atol=1e-10)

    def test_same_day_and_lagged_axes_are_ordered(self):
        x = np.random.default_rng(533).uniform(-1, 1, 100)
        y = np.r_[np.zeros(7), 2 * x[:-7] + 0.3]
        xy = np.column_stack([x, y])
        result = links.panel(xy, "raw", 7)
        self.assertEqual(result["n"], 93)
        self.assertAlmostEqual(result["r"], 1)
        self.assertAlmostEqual(result["intercept"], 0.3)
        self.assertAlmostEqual(result["slope"], 2)
        self.assertLess(abs(links.panel(xy, "raw", 0)["r"]), 0.5)
        self.assertLess(abs(links.panel(xy[:, ::-1], "raw", 7)["r"]), 0.5)

    def test_fit_and_correlation_include_off_chart_rows(self):
        x = np.arange(-4, 5)
        xy = np.column_stack([x, -x])
        xy[-2] = [7, 10]
        result = links.panel(xy, "raw", 0)
        self.assertIn([0, 29, 1], result["cells"])
        self.assertIn([29, 0, 1], result["cells"])
        self.assertEqual(result["outside"], 1)
        self.assertEqual(sum(v for _, _, v in result["cells"]), len(x) - 1)
        self.assertGreater(result["r"], -0.99)
        a, b = xy.T
        slope = np.mean((a-a.mean()) * (b-b.mean())) / a.var()
        self.assertAlmostEqual(result["slope"], slope)


class NetworkTests(unittest.TestCase):
    def test_mappings_are_unique_and_disjoint(self):
        stocks = [s for _, _, names in links.GROUPS.values() for s in names]
        self.assertEqual(len(set(stocks)), len(stocks))
        self.assertFalse(set(stocks) & set(links.OMIT))
        self.assertEqual(len(stocks) + len(links.OMIT), 36)

    def test_customer_weight_direction_and_coverage(self):
        flows = links.read_flows()
        weights, coverage = links.flow_weights(flows)
        codes = list(links.GROUPS)
        # Machinery commodity row. Motor vehicles consume 44,654 of
        # 267,828 in non-self sales. Industrial peers stay out of the proxy.
        i, j = codes.index("333"), codes.index("3361MV")
        self.assertEqual(flows["333"]["3361MV"], 44654)
        self.assertEqual(flows["3361MV"]["333"], 15807)
        self.assertAlmostEqual(weights[i, j] * coverage["333"], 44654/267828)
        self.assertEqual(weights[i, codes.index("3364OT")], 0)
        self.assertIsNone(coverage["452"])
        self.assertEqual(coverage["213"], 0)
        self.assertEqual(weights[codes.index("213")].sum(), 0)

    def test_shuffles_preserve_row_weights_and_excluded_families(self):
        weights, _ = links.flow_weights(links.read_flows())
        sectors = np.array([sector for _, sector, _ in links.GROUPS.values()])
        excluded = sectors[:, None] == sectors[None, :]
        rng = np.random.default_rng(55)
        self.assertFalse(weights[excluded].any())
        for _ in range(5):
            other = links.label_shuffle(weights, rng)
            self.assertFalse(np.array_equal(weights, other))
            self.assertFalse(other[excluded].any())
            np.testing.assert_array_equal(np.sort(weights), np.sort(other))

    def test_forecast_is_one_day_ahead_with_no_future_refit(self):
        rng = np.random.default_rng(17)
        market, customer = rng.normal(size=(2, 80))
        target = np.r_[0, 2 * customer[:-1] - 3 * market[:-1]]
        losses = links.forecast_loss(target, market, 50, customer)
        self.assertEqual(len(losses), 30)
        np.testing.assert_allclose(losses, 0, atol=1e-15)
        self.assertGreater(links.forecast_loss(target, market, 50).mean(), 0.1)
        # An unanticipated target change on the very first test day can
        # affect the loss but cannot alter the mean fit or training scale.
        target[50] += 4
        changed = links.forecast_loss(target, market, 50, customer)
        self.assertAlmostEqual(changed[0], 16 / target[:50].var())
        np.testing.assert_allclose(changed[1:], 0, atol=1e-15)

    def test_constant_relative_gain_and_negative_sign(self):
        a = np.arange(1, 89, dtype=float)
        np.testing.assert_allclose(links.interval(a, a*1.1), [-10, -10])
        self.assertAlmostEqual(links.gain(a, 0.8*a), 20)

    def test_wrong_panel_and_table_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Study 51 panel"):
            links.load_returns(links.BEA)
        with self.assertRaisesRegex(ValueError, "BEA Use table"):
            links.read_flows(links.SUMMARY)


class SummaryTests(unittest.TestCase):
    def test_chart_counts_and_earlier_study_agree(self):
        panels = json.loads(links.SUMMARY.read_text())["pair"]["panels"]
        previous = links.SUMMARY.parent.parent / "Relationships" / "study.json"
        xom = json.loads(previous.read_text(encoding="utf-8"))["xom"]
        self.assertEqual(len(panels), 6)
        for i, p in enumerate(panels):
            self.assertEqual(p["n"], 690 - p["lag"])
            self.assertEqual(p["n"], p["outside"] + sum(c for _, _, c in p["cells"]))
            self.assertTrue(all(0 <= x < 30 and 0 <= y < 30 and c > 0 for x,y,c in p["cells"]))
            if p["adjustment"] == "raw":
                self.assertAlmostEqual(p["r"], xom["later" if p["lag"] else "same"]["r"], 6)
        self.assertAlmostEqual(panels[4]["r"], 0.54549363)
        self.assertAlmostEqual(panels[5]["r"], 0.02510492)

    def test_coverage_placebo_counts_and_mse_match(self):
        data = json.loads(links.SUMMARY.read_text())["network"]
        groups = data["groups"]
        self.assertEqual(data["mapped"], sum(len(g["symbols"]) for g in groups))
        self.assertEqual(data["edges"], sum(len(g["customers"]) for g in groups))
        self.assertEqual(data["stocks"], sum(len(g["symbols"]) for g in groups if g["customers"]))
        self.assertEqual(data["eligible"], 0)
        self.assertLess(max(g["coverage"] or 0 for g in groups), links.COVERAGE)
        for g in groups:
            self.assertEqual(g["gain"] is None, not g["customers"])
            if g["customers"]:
                self.assertAlmostEqual(sum(w["weight"] for w in g["customers"]), 1, 6)
        placebo = data["placebo"]
        self.assertEqual(len(placebo["gains"]), links.SHUFFLES)
        self.assertEqual(placebo["atLeast"], sum(g >= data["gain"] for g in placebo["gains"]))
        self.assertAlmostEqual(data["gain"], 100 * (1-data["model"]/data["baseline"]), 5)
        self.assertLess(data["interval"][0], 0)
        self.assertGreater(data["interval"][1], 0)


if __name__ == "__main__":
    unittest.main()
