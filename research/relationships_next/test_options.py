"""Unit and evidence checks for the four issuer windows. No raw fixture required."""
from fractions import Fraction
import json
from pathlib import Path
import unittest
from unittest.mock import Mock

if __package__:
    from . import options as study
else:
    import options as study


class StraddleTests(unittest.TestCase):
    def test_valid_prices_only(self):
        self.assertEqual(study.cents("1.05"), 105)
        for text in ("-1.50", "0.001", "Infinity", "NaN"):
            with self.assertRaises(ValueError):
                study.cents(text)

    def test_invalid_or_absent_leg_never_becomes_a_price(self):
        call = {"Call": (100, 120)}
        self.assertIsNone(study.straddle(call))
        for bad, status in [((20, 15), "crossed"), ((0, 25), "zero"), ((10, 10), "locked")]:
            self.assertEqual(study.quality(bad), status)
            self.assertIsNone(study.straddle({**call, "Put": bad}))

    def test_ask_to_bid_sign_regression(self):
        # Bionic cross-check. In cents, (105 + 70) minus (120 + 80) = -25.
        entry = study.straddle({"Call": (100, 120), "Put": (60, 80)})
        exit_pair = study.straddle({"Call": (105, 125), "Put": (70, 90)})
        mid, drag, adjusted = study.changes(entry, exit_pair)
        self.assertEqual(exit_pair[0] - entry[1], -25)
        self.assertEqual(mid * 180, 15)
        self.assertEqual(drag * 180, 40)
        self.assertEqual(adjusted * 180, -25)
        self.assertEqual(study.summary([(mid, drag, adjusted)])["afterSpreadUp"], 0)

    def test_exactly_flat_does_not_count_as_positive(self):
        # Half-cent midpoint must not be rounded on either side.
        gain, drag, net = study.changes((100, 101), (101, 102))
        self.assertEqual(gain, Fraction(2, 201))
        self.assertEqual(drag, gain)
        self.assertEqual(net, 0)
        self.assertEqual(study.summary([(gain, drag, net)])["afterSpreadUp"], 0)

    def test_different_expiry_or_strike_does_not_match(self):
        first, event, last = study.WINDOWS["SM"]
        pair = {"Call": (40, 50), "Put": (35, 40)}
        start = {("2025-05-16", 2200): pair}
        final = {("2025-05-16", 2250): pair, ("2025-06-20", 2200): pair}
        result, _ = study.summarize("SM", {first: start, event: start, last: final},
                                    {first: 2200, last: 2100})
        self.assertEqual((result["missing"], result["matched"]), (1, 0))
        self.assertIsNone(result["medianHurdlePct"])

    def test_eligibility_cannot_depend_on_later_coverage(self):
        first, event, last = study.WINDOWS["CRK"]
        good = {"Call": (100, 120), "Put": (50, 55)}
        bad = {**good, "Put": (0, 55)}
        a, b, c, d = [("2025-05-16", s) for s in [1900, 2000, 2100, 2200]]
        book = {first: {a: good, b: good, c: good, d: bad}, event: {},
                last: {a: good, b: bad, d: good}}
        first_run, _ = study.summarize("CRK", book, {first: 2000, last: 2100})
        self.assertEqual([first_run[k] for k in ("firstPairs", "eligible", "matched", "allThree",
                                                  "invalid", "missing")], [4, 3, 1, 0, 1, 1])
        # Both endpoints at precisely 5% moneyness are included.
        self.assertEqual(first_run["nearMoneyEligible"], 3)
        book[last] = {}
        second_run, _ = study.summarize("CRK", book, {first: 2000, last: 1000})
        for field in ("eligible", "nearMoneyEligible", "nearMoneyCostPct"):
            self.assertEqual(first_run[field], second_run[field])
        self.assertEqual(second_run["matched"], 0)
        self.assertIsNone(second_run["medianAfterSpreadPct"])

    def test_pinned_receipts_required(self):
        fixture = Mock(spec=Path)
        fixture.name = "EQT-quotes.json"
        fixture.read_bytes.return_value = b'{"data":{"rows":[]}}'
        with self.assertRaisesRegex(ValueError, "Source changed"):
            study.rows(fixture, study.OPTION_FIELDS)

    def test_published_aggregates_and_missing_evidence(self):
        data = json.loads(study.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual([data[k] for k in ("quotes", "positive", "zero", "crossed", "locked")],
                         [640, 613, 26, 1, 0])
        self.assertEqual([data[k] for k in ("firstPairs", "eligible", "matched", "allThree",
                                              "missing", "invalid", "midUp", "afterSpreadUp")],
                         [106, 99, 57, 54, 38, 4, 9, 3])
        self.assertEqual(data["medianHurdlePct"], 12.2172)
        for row in [data, *data["events"]]:
            self.assertEqual(row["matched"] + row["invalid"] + row["missing"], row["eligible"])
            self.assertLessEqual(row["afterSpreadUp"], row["midUp"])
            self.assertLessEqual(row["allThree"], row["matched"])
            self.assertLessEqual(row["medianAfterSpreadPct"], row["medianMidChangePct"])
        for key in ("forecast", "impliedEdge", "executable"):
            self.assertIsNone(data[key])
        self.assertEqual(data["synchronized"], 0)
        self.assertEqual(data["sources"], study.SOURCES)
        self.assertEqual(data["revisions"], [study.OPTIONS_REVISION, study.STOCKS_REVISION])
        self.assertEqual([e["ticker"] for e in data["events"]], list(study.WINDOWS))


if __name__ == "__main__":
    unittest.main()

