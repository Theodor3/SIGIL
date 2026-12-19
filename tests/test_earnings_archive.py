from copy import deepcopy
from itertools import permutations
import json
import unittest

from research.offline.check_archive import example
from research.offline.earnings_archive import decode, evaluate, freeze


class EarningsArchive(unittest.TestCase):
    def setUp(self):
        self.packet = example()
        self.design = self.packet["design"]
        self.observed = self.packet["observations"]
        self.forecast = self.design["forecasts"][0]
        self.result = self.observed["actuals"][0]
        self.quotes = self.observed["quotes"]
        self.receipt = freeze(self.design)["receipt"]

    def test_receipt_and_exact_pnl(self):
        self.assertEqual(self.receipt, "22b57025772cd80343cc964b0cdf05bb00efd5d11e737c4383bc62256aa4cc99")
        report = evaluate(decode(json.dumps(self.packet, sort_keys=True)), self.receipt)
        self.assertEqual(report["status"], "descriptive_only")
        self.assertEqual(report["observed_incremental_bps"], -295)
        self.assertFalse(report["timestamp_independently_verified"])
        self.assertEqual(report["accounting"]["events"][0]["entry_ms"], 50)

    def test_no_outcome_fields_when_freezing(self):
        for obj in (self.packet, dict(self.design, result=4), dict(self.design, quotes=[])):
            with self.assertRaises(ValueError):
                freeze(obj)
        self.forecast["values"]["actual"] = 99
        with self.assertRaises(ValueError):
            freeze(self.design)

    def test_bad_json_inputs(self):
        for text in ('{"x":1,"x":1}', '{"n":NaN}', '{"n":1e1}', '{"n":1.5}', '{"n":Infinity}'):
            with self.assertRaises(ValueError):
                decode(text)

    def test_edited_design_rejected_before_observations(self):
        for key, value in [("kind", "archive"), ("cost_bps", 0),
                           ("freeze_ref", "replacement"), ("quote_source", "new"),
                           ("frozen_at", "2026-12-17T21:01:00Z"), ("missing_range", [-1, 2])]:
            packet = {"design": dict(self.design, **{key: value}), "observations": {}}
            with self.assertRaisesRegex(ValueError, "differs"):
                evaluate(packet, self.receipt)
        self.forecast["values"]["eps"] = 101
        with self.assertRaisesRegex(ValueError, "differs"):
            evaluate(self.packet, self.receipt)

    def test_after_close_and_decision_edges(self):
        self.result["published"] = "2026-12-17T21:00:00Z"
        with self.assertRaises(ValueError):
            evaluate(self.packet, self.receipt)
        self.result["published"] = "2026-12-17T21:00:00.001Z"
        self.result["received"] = "2026-12-18T14:39:00Z"
        self.assertEqual(evaluate(self.packet, self.receipt)["status"], "descriptive_only")
        self.result["received"] = "2026-12-18T14:39:00.001Z"
        report = evaluate(self.packet, self.receipt)
        self.assertEqual(report["gaps"], {"EXAMPLE": "invalid_release_clock"})
        self.assertIsNone(report["observed_incremental_bps"])
        self.result["published"] = "2026-12-18T05:00:00Z"
        with self.assertRaises(ValueError):
            evaluate(self.packet, self.receipt)

    def test_call_filing_and_scheduled_time_are_not_results(self):
        for kind in ("conference_call", "filing_accepted", "planned_release"):
            self.result["kind"] = kind
            with self.assertRaises(ValueError):
                evaluate(self.packet, self.receipt)

    def test_forecast_must_have_been_available(self):
        for key, value in [("received", "2026-12-17T21:00:00.001Z"),
                           ("published", "2026-12-17T21:00:01Z"), ("ref", ""),
                           ("received", None), ("source", "other"), ("revision", True)]:
            bad = dict(self.design, forecasts=[dict(self.forecast, **{key: value})])
            with self.assertRaises(ValueError):
                freeze(bad)

    def test_financial_bases_cannot_mix(self):
        for field, value in [("issuer", "OTHER"), ("period", "annual"), ("currency", "EUR"),
                             ("basis", "adjusted"), ("scale", "units"), ("split_basis", "split"),
                             ("fiscal_end", "2026-09-30")]:
            for record in (self.forecast, self.result):
                before = record["target"]
                record["target"] = dict(before, **{field: value})
                with self.assertRaises(ValueError):
                    evaluate(self.packet, self.receipt)
                record["target"] = before

    def test_duplicate_and_unknown_issuer(self):
        self.observed["actuals"].append(deepcopy(self.result))
        with self.assertRaises(ValueError):
            evaluate(self.packet, self.receipt)
        self.design["roster"].append(deepcopy(self.design["roster"][0]))
        with self.assertRaises(ValueError):
            freeze(self.design)

    def test_unknowns_never_report_a_measured_zero(self):
        for key, expected in [("actuals", "missing_event"), ("quotes", "no_entry")]:
            packet = dict(self.packet, observations=dict(self.observed, **{key: []}))
            answer = evaluate(packet, self.receipt)
            self.assertEqual(answer["status"], "incomplete")
            self.assertEqual(answer["gaps"], {"EXAMPLE": expected})
            self.assertIsNone(answer["observed_incremental_bps"])
        self.result["values"]["sales"] = 111
        answer = evaluate(self.packet, self.receipt)
        self.assertEqual(answer["status"], "no_different_entries")
        self.assertIsNone(answer["observed_incremental_bps"])

    def test_revision_conflict_and_withdrawal(self):
        for values, state in [([None], "withdrawn"), ([None, self.forecast["values"]], "conflicting_estimate")]:
            self.design["forecasts"] = [self.forecast] + [
                dict(self.forecast, revision=2, values=v) for v in values]
            sealed = freeze(self.design)
            self.assertEqual(sealed["forecast_status"]["EXAMPLE"], state)
            report = evaluate(self.packet, sealed["receipt"])
            self.assertEqual(report["gaps"], {"EXAMPLE": state})

    def test_wrong_clock_symbol_feed_or_units(self):
        for key, value in [("issuer", "OTHER"), ("source", "late"), ("bid", True),
                           ("received", "2026-12-18T14:40:00Z"),
                           ("at", "2026-12-18T14:39:59Z")]:
            self.observed["quotes"] = [dict(self.quotes[0], **{key: value})]
            with self.assertRaises(ValueError):
                evaluate(self.packet, self.receipt)
        self.observed["quotes"] = [dict(self.quotes[0], at="2026-12-25T14:40:00Z",
                                         received="2026-12-25T14:40:01Z")]
        with self.assertRaisesRegex(ValueError, "outside"):
            evaluate(self.packet, self.receipt)

    def test_late_quote_cannot_backfill_exit(self):
        self.quotes[-1]["received"] = "2026-12-28T14:41:00Z"
        answer = evaluate(self.packet, self.receipt)
        self.assertEqual(answer["gaps"]["EXAMPLE"], "unresolved")
        self.assertEqual(answer["accounting"]["incremental_range_bps"], (-500, 500))
        self.assertIsNone(answer["observed_incremental_bps"])
        self.assertEqual(answer["quote_timing"]["EXAMPLE"]["exit"]["late_snapshots"], 1)

    def test_skew_is_reported_without_relaxing_synchronization(self):
        self.quotes[1]["at"] = "2026-12-18T14:40:00.011Z"
        report = evaluate(self.packet, self.receipt)
        entry = report["quote_timing"]["EXAMPLE"]["entry"]
        self.assertEqual(entry["closest_gap_ms"], 1)
        self.assertEqual(entry["shared_times"], 0)
        self.assertEqual(report["gaps"], {"EXAMPLE": "no_entry"})
        self.assertIsNone(report["observed_incremental_bps"])
        self.quotes.append(dict(self.quotes[1], at=self.quotes[0]["at"],
                                received="2026-12-18T14:40:00.060Z"))
        report = evaluate(self.packet, self.receipt)
        self.assertEqual(report["quote_timing"]["EXAMPLE"]["entry"]["shared_times"], 1)
        self.assertEqual(report["gaps"], {"EXAMPLE": "no_entry"})

    def test_raw_overlap_does_not_override_price_validation(self):
        self.quotes[1]["bid"] = self.quotes[1]["ask"]
        report = evaluate(self.packet, self.receipt)
        self.assertEqual(report["quote_timing"]["EXAMPLE"]["entry"]["closest_gap_ms"], 0)
        self.assertEqual(report["gaps"], {"EXAMPLE": "no_entry"})
        self.observed["quotes"] = []
        self.assertIsNone(evaluate(self.packet, self.receipt)["quote_timing"]["EXAMPLE"]["entry"]["closest_gap_ms"])

    def test_delivery_order_does_not_change_results(self):
        original = evaluate(self.packet, self.receipt)
        for order in permutations(self.quotes):
            self.observed["quotes"] = list(order)
            got = evaluate(self.packet, self.receipt)
            self.assertEqual(got["accounting"], original["accounting"])
        self.assertNotEqual(got["observations_sha256"], original["observations_sha256"])

    def test_frozen_denominator_includes_unreported_issuer(self):
        self.design["roster"].append(dict(self.design["roster"][0], issuer="UNREPORTED"))
        sealed = freeze(self.design)
        self.assertEqual(sealed["forecast_status"]["UNREPORTED"], "missing_estimate")
        answer = evaluate(self.packet, sealed["receipt"])
        self.assertIsNone(answer["observed_incremental_bps"])
        self.assertEqual(answer["accounting"]["slots"], 2)
        self.assertEqual(answer["accounting"]["incremental_bps"], -147.5)
