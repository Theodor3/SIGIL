from dataclasses import replace
from itertools import permutations
import unittest

from research.offline.quote_replay import Fill, Tick, first_match, prior_close, snapshot


def book(at, received, bid=100, ask=102):
    return [Tick("bid", at, received, bid), Tick("ask", at, received, ask)]


class QuoteReplay(unittest.TestCase):
    def test_current_bid_cannot_validate_a_future_or_late_ask(self):
        now = 10_000
        bid = Tick("bid", now - 250, now - 200, 100)
        exact = Tick("ask", now - 50, now, 101)
        for at in (now + 500, now - 50):
            self.assertEqual(snapshot([bid, Tick("ask", at, now + 500, 101)], now),
                             (None, "missing_ask"))
        self.assertEqual(snapshot([bid, exact], now), ((100, 101), None))
        self.assertEqual(snapshot([bid, exact], now, start=now - 1000), (None, "missing_ask"))

    def test_closed_bin_and_inclusive_decision(self):
        for source, receipt, in_bar in [(0, 0, True), (59, 59, True), (59, 60, False),
                                         (60, 60, False), (-1, 0, False)]:
            rows = book(source, receipt)
            self.assertEqual(snapshot(rows, 60, start=0)[0] is not None, in_bar)
            self.assertEqual(snapshot(rows, 60)[0], (100, 102))

    def test_late_bar_correction_cannot_replace_more_recent_close(self):
        tape = [(0, 5, 100), (60, 65, 101), (120, 123, 102), (0, 124, 999)]
        for rows in permutations(tape):
            self.assertEqual([prior_close(rows, t) for t in (5, 60, 120, 123, 124, 125)],
                             [None, 100, 101, 101, 102, 102])
        self.assertEqual(prior_close(tape + [(120, 124, 103)], 125), 103)
        self.assertEqual(prior_close(tape + [(150, 149, 5)], 149), 102)
        for row in [(150, 149, 5), (120, 123, 101), (120, 123, 102.0)]:
            with self.assertRaises(ValueError):
                prior_close(tape + [row], 150)

    def test_age_on_each_side(self):
        self.assertEqual(snapshot(book(0, 0), 2000)[0], (100, 102))
        self.assertEqual(snapshot(book(0, 0), 2001)[1], "stale_bid")
        for side, value, reason in [("bid", 101, "stale_ask"), ("ask", 104, "stale_bid")]:
            self.assertEqual(snapshot(book(0, 0) + [Tick(side, 2000, 2001, value)], 2001)[1], reason)

    def test_invalid_updates_do_not_revive_old_prices(self):
        for value in (None, 0, -1, True, 102.0, "102"):
            update = Tick("ask", 4, 5, value)
            self.assertEqual(snapshot(book(0, 0) + [update], 5)[1], "invalid_ask")
        for bid, reason in [(102, "locked"), (103, "crossed")]:
            self.assertEqual(snapshot(book(1, 1, bid), 1)[1], reason)
        self.assertEqual(snapshot(book(1, 1)[:1], 1)[1], "missing_ask")

    def test_late_old_tick_and_conflicting_retransmission(self):
        rows = book(5, 5) + [Tick("bid", 4, 9, 105), Tick("bid", 10, 10, 110)]
        for order in permutations(rows):
            self.assertEqual(snapshot(order, 10, start=0)[0], (100, 102))
        for order in permutations(book(5, 5) + [Tick("bid", 5, 5, 101)]):
            self.assertEqual(snapshot(order, 5)[1], "invalid_bid")

    def test_first_valid_synchronized_instant_and_rejection_counts(self):
        stock = book(0, 0, 103) + book(2, 2) + book(3, 4, 110, 111)
        market = book(0, 0) + book(1, 2) + book(3, 3, 200, 202)
        fill, rejected = first_match(stock[::-1], market, "ask")
        self.assertEqual(fill, Fill(4, 111, 202))
        self.assertEqual(rejected, {"stock_crossed": 1, "benchmark_time_mismatch": 2})
        self.assertEqual(first_match(stock, market, "bid")[0], Fill(4, 110, 200))

    def test_no_lookahead_at_window_end(self):
        for at, received, valid in [(0, 2000, True), (0, 2001, False),
                                    (59999, 59999, True), (59999, 60000, False)]:
            tape = book(at, received)
            self.assertEqual(first_match(tape, tape, "ask")[0] is not None, valid)
        bad = replace(book(0, 0)[0], at=70000, received=60000)
        self.assertEqual(first_match([bad], [], "bid"), (None, {"empty_window": 1}))

    def test_later_malformed_content_cannot_break_earlier_fill(self):
        bad = Tick("ask", None, 9, None)
        self.assertEqual(first_match([bad, *book(0, 0)], book(0, 0), "ask")[0],
                         Fill(0, 102, 102))
        self.assertEqual(first_match(book(-1, 0), book(-1, 0), "bid")[1], {"empty_window": 1})
        with self.assertRaises(ValueError):
            first_match([bad], [], "ask")
