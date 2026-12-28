"""No external data or broker calls. All prices and activity rows are invented."""
from copy import deepcopy
from datetime import datetime
import json
import unittest

from research.paper_league.audit import after_last_fill, review


def _fixture():
    def order(seq, side, qty, price):
        return dict(seq=seq, symbol="XYZ", side=side, qty=qty, filled_qty=qty if price else 0,
                    status="filled" if price else "expired", filled_avg_price=price,
                    submitted_at="2026-07-10T14:00:00Z",
                    filled_at="2026-07-10T14:01:00Z" if price else None)

    def fill(seq, side, qty, price, second):
        return dict(seq=seq, symbol="XYZ", side=side, qty=qty, price=price, activity_type="FILL",
                    transaction_time=f"2026-07-10T14:00:{second:02}Z")

    def mark(day, equity):
        return [int(datetime.fromisoformat(f"2026-07-{day}T00:00:00Z").timestamp()), equity]

    return {
        "account": dict(cash="79.75", equity="109.75", long_market_value=30, short_market_value=0),
        "orders": [order(1, "buy", 4, 12), order(2, "sell", 2, 14), order(3, "sell", 1, None)],
        "activities": [
            {"activity_type": "JNLC", "net_amount": "100"},
            fill(2, "sell", 2, 14, 3),  # Deliberately reverse the time order.
            fill(1, "buy", 2, 14, 2), fill(1, "buy", 2, 10, 1),
            {"activity_type": "DIV", "net_amount": 1},
            {"activity_type": "FEE", "net_amount": "-0.25"},
            {"activity_type": "WH", "net_amount": -1},
        ],
        "positions": [dict(symbol="XYZ", qty=2, side="long", market_value=30, current_price=15)],
        "history": [mark(10, 100), mark(11, 108)],
    }, {"2026-07-09": [40, 50], "2026-07-10": [55, 51]}


class AuditTest(unittest.TestCase):
    def test_post_fill_proxy_keeps_residual_and_delays_sale(self):
        rec, spy = _fixture()
        report = review(rec, spy)
        report["curve"].extend([{"date": "2026-07-13", "equity": 111},
                                {"date": "2026-07-14", "equity": 106}])
        marks = {"XYZ": {"2026-07-10": [12,14], "2026-07-13": [50,15],
                         "2026-07-14": [16,12]}}
        out = after_last_fill(report, marks, (1,))
        self.assertEqual(out["contributions"], {"XYZ":-4})
        self.assertEqual(out["unassigned"], 2)
        self.assertEqual(out["cashTests"][0]["sellDate"], "2026-07-14")
        self.assertAlmostEqual(out["cashTests"][0]["vsHolding"], 32*.999-24)
        with self.assertRaises(ValueError):
            after_last_fill(report, marks, (2,))
        with self.assertRaises(ValueError):
            after_last_fill(report, {}, (1,))

    def test_split_fills_fifo_time_and_session(self):
        record, spy = _fixture()
        original = deepcopy(record)
        out = review(record, spy)
        self.assertEqual(original, record)
        self.assertEqual(out["realized"], 8)
        self.assertEqual(out["unrealized"], 2)
        self.assertEqual(out["equity"], 109.75)
        self.assertEqual(out["cash"], 79.75)
        self.assertEqual(out["positions"][0]["fifoBasis"], 28)
        self.assertEqual([x["fillCount"] for x in out["orders"]], [2, 1, 0])
        self.assertEqual([x["realized"] for x in out["orders"]], [0, 8, 0])
        self.assertEqual(out["curve"][-1], {"date": "2026-07-10", "equity": 108, "spy": 102})
        json.dumps(out, allow_nan=False)

    def test_reject_corrupt_orders_and_fills(self):
        for group, i, field, value in [
            ("orders", 0, "filled_qty", 3), ("orders", 1, "qty", 4),
            ("orders", 2, "filled_qty", 1), ("orders", 0, "filled_avg_price", "12.02"),
            ("orders", 1, "seq", 1), ("activities", 1, "seq", 3),
            ("activities", 2, "symbol", "OTHER"), ("activities", 1, "side", "buy"),
            ("activities", 1, "transaction_time", "2026-07-10T14:00:00Z"),
            ("activities", 3, "price", "NaN"), ("activities", 4, "activity_type", "SPLIT"),
        ]:
            with self.subTest(group=group, i=i, field=field):
                record, spy = _fixture()
                record[group][i][field] = value
                with self.assertRaises(ValueError):
                    review(record, spy)

    def test_reject_mismatched_account(self):
        for key in ["cash", "equity", "long_market_value", "short_market_value"]:
            with self.subTest(key=key):
                record, spy = _fixture()
                record["account"][key] = 0.01
                with self.assertRaises(ValueError):
                    review(record, spy)
        for patch in [dict(qty=1), dict(current_price=17), dict(side="short")]:
            with self.subTest(patch=patch):
                record, spy = _fixture()
                record["positions"][0].update(patch)
                with self.assertRaises(ValueError):
                    review(record, spy)

    def test_fail_closed_on_missing_evidence(self):
        for group in ["positions", "activities", "orders", "history"]:
            with self.subTest(group=group):
                record, spy = _fixture()
                record[group].pop(0)  # Remove the funded order, not the unfilled expiry.
                with self.assertRaises(ValueError):
                    review(record, spy)
        record, spy = _fixture()
        spy.pop("2026-07-10")
        with self.assertRaises(ValueError):
            review(record, spy)
