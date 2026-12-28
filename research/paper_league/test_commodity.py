"""Synthetic and deterministic controls for commodity-repricing-v1."""
import json
import unittest

import numpy as np

from research.paper_league import commodity as c


def fixture(oil=.05, gas=0., reflected=0., flip=False, market=0.):
    """Known orthogonal factors per half. Last five rows are entirely held out."""
    rng = np.random.default_rng(2603)
    dates = np.busday_offset("2024-01-02", np.arange(127)).astype(str).tolist()
    names = ["XOM", "SLB", "COP", "CVX", "OXY", "AAPL"]
    halves = []
    for length in (61, 60):
        v = rng.normal(size=(length, 4))
        q = np.linalg.qr(v - v.mean(axis=0))[0]
        halves.append(q * np.sqrt(length-1) / 100)
    spy, crude, ng, noise = np.concatenate(halves).T
    spy = np.r_[spy, np.array([2., -2., 1., 1., -2.])*.001 + market / 5]
    crude = np.r_[crude, np.full(5, oil / 5)]
    ng = np.r_[ng, np.full(5, gas / 5)]
    noise = np.r_[noise, np.zeros(5)]
    direct = crude * .55 + noise * .5
    if flip:
        direct[:61] = -.2 * crude[:61] + noise[:61] * .5
    direct[-5:] = reflected / 5
    gas_stock = ng * .55 + .5 * noise
    gas_stock[-5:] = 0.
    y = np.column_stack([direct, direct, gas_stock, -crude, direct, direct])
    prices = lambda log_r: 100. * np.exp(np.cumsum(np.r_[np.zeros_like(log_r[:1]), log_r], axis=0))
    stocks = prices(np.column_stack([y + .8 * spy[:, None], spy]))
    factors = {"USO": prices(.4 * spy + crude), "UNG": prices(-.2 * spy + ng)}
    return dates, names, stocks, {"proxies": factors}


class CommodityTest(unittest.TestCase):
    def test_known_betas_and_shock_scale(self):
        r = c.diagnose(*fixture(oil=.035))
        self.assertEqual(set(r["scores"]), {"XOM", "OXY", "SLB"})
        self.assertAlmostEqual(r["stocks"]["XOM"]["beta"]["USO"], .55 / 1.1)
        self.assertAlmostEqual(r["stocks"]["XOM"]["impliedLogPct"], 1.75)
        self.assertAlmostEqual(r["z"]["USO"], 3.5 / np.sqrt(5 * 119 / 120))
        self.assertAlmostEqual(r["scores"]["XOM"], 2 * r["scores"]["SLB"])
        json.dumps(r, allow_nan=False)

    def test_market_only_adjustment_does_not_change_signals(self):
        self.assertEqual(c.signal(*fixture(oil=0., market=.12)), {})
        baseline = c.signal(*fixture(oil=.03))
        revised = c.signal(*fixture(oil=.03, market=-.14))
        for name in baseline:
            self.assertAlmostEqual(revised[name], baseline[name])

    def test_filter_unstable_or_negative_exposure(self):
        self.assertEqual(c.signal(*fixture(flip=True)), {})
        self.assertNotIn("CVX", c.signal(*fixture()))
        self.assertIn("No stable", c.explain(*fixture(flip=True)))

    def test_repricing_no_reversal_or_boost(self):
        bare = c.signal(*fixture(oil=.03))["XOM"]
        partial = c.signal(*fixture(oil=.03, reflected=.0075))["XOM"]
        self.assertAlmostEqual(bare / 2, partial)
        self.assertEqual(c.signal(*fixture(oil=.035, reflected=.03)), {})
        self.assertAlmostEqual(c.signal(*fixture(oil=.03, reflected=-.03))["XOM"], bare)
        self.assertAlmostEqual(c.signal(*fixture(oil=-.03))["XOM"], -bare)
        self.assertEqual(c.signal(*fixture(oil=-.035, reflected=-.03)), {})

    def test_strong_gas_weak_oil_and_limits(self):
        scores = c.signal(*fixture(oil=.018, gas=-.06))
        self.assertEqual(set(scores), {"COP"})
        self.assertLess(scores["COP"], 0.)
        self.assertEqual(c.signal(*fixture(oil=.012, gas=.009)), {})
        big = c.diagnose(*fixture(oil=1.))
        self.assertAlmostEqual(big["stocks"]["XOM"]["impliedLogPct"], 1.5 * np.sqrt(5 * 119 / 120))
        self.assertTrue(all(abs(x) <= 1 for x in big["scores"].values()))

    def test_last_five_returns_never_refit_exposure(self):
        a = c.diagnose(*fixture())["stocks"]
        b = c.diagnose(*fixture(oil=-.6, gas=.23, reflected=.21))["stocks"]
        for name in a:
            for key in c.PROXIES:
                self.assertAlmostEqual(a[name]["beta"][key], b[name]["beta"][key])

    def test_aligned_cutoff_roster_permutation_and_units(self):
        dates, names, prices, context = fixture(oil=.035)
        result = c.signal(dates, names, prices, context)
        permuted = np.column_stack([prices[:, :-1][:, ::-1], prices[:, -1]])
        revised = c.signal(dates, names[::-1], permuted, context)
        self.assertEqual(result, revised)
        proxies = {k: np.r_[np.nan, x * .01] for k, x in context["proxies"].items()}
        extended = np.vstack([prices[:1], prices * .001])
        second = c.signal(["2023-12-29", *dates], names, extended, {"proxies": proxies})
        for t in result:
            self.assertAlmostEqual(result[t], second[t])
        with self.assertRaises(ValueError):
            c.signal(dates, names, prices, {"proxies": proxies})
        with self.assertRaises(ValueError):
            c.signal(dates[::-1], names, prices, context)
        with self.assertRaises(ValueError):
            c.signal(dates, ["XOM"] * len(names), prices, context)

    def test_bad_prices_and_missing_inputs_abstain(self):
        for bad in (0., -1., np.inf, np.nan):
            args = fixture()
            args[-1]["proxies"]["USO"][-37] = bad
            self.assertEqual(c.signal(*args), {})
        dates, names, prices, ctx = fixture()
        self.assertEqual(c.signal(dates, names, prices, {}), {})
        self.assertEqual(c.signal(dates[:-1], names, prices[:-1], ctx), {})
        stale = prices.copy()
        stale[-4:, 0] = stale[-1, 0]
        self.assertEqual(c.signal(dates, names, stale, ctx), {})
        ctx["proxies"]["UNG"] = ctx["proxies"]["USO"]
        self.assertEqual(c.signal(dates, names, prices, ctx), {})
        self.assertIn("Cannot separate", c.explain(dates, names, prices, ctx))

    def test_no_before_map_and_no_unrelated_names(self):
        dates, names, prices, ctx = fixture()
        early = np.busday_offset("2022-01-03", np.arange(127)).astype(str).tolist()
        self.assertEqual(c.signal(early, names, prices, ctx), {})
        self.assertEqual(c.signal(dates, ["AAPL"], prices[:, -2:], ctx), {})
        self.assertIn("below", c.explain(*fixture(oil=.01)))
        self.assertIn("observed", c.explain(*fixture()))
