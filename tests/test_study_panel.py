from copy import deepcopy
from collections import Counter
from datetime import date, timedelta
from fractions import Fraction
import unittest

from research.offline.check_archive import example
from research.offline.earnings_archive import freeze
from research.offline.session_clock import iso, session_clock
from research.offline.study_panel import compare_panel


def cohort(day, issuer, delta, end="2026-11-30"):
    """Invent one $50 entry, no costs, flat benchmark. One cent is two bp."""
    packet = example()
    d, o = packet["design"], packet["observations"]
    clock = session_clock(day)
    d.update(session=day, frozen_at=iso(clock.close), cost_bps=0)
    for record in (d["roster"][0], d["forecasts"][0]["target"], o["actuals"][0]["target"]):
        record.update(issuer=issuer, fiscal_end=end)
    d["forecasts"][0].update(published=iso(clock.close - 10), received=iso(clock.close))
    o["actuals"][0].update(published=iso(clock.close + 10), received=iso(clock.close + 15))
    for q, start in zip(o["quotes"], [clock.entry, clock.entry, clock.exit, clock.exit]):
        q.update(at=iso(start), received=iso(start + 20))
        if q["issuer"] != "SPY":
            q["issuer"] = issuer
    o["quotes"][2].update(bid=5000 - delta // 2, ask=5001 - delta // 2)
    o["quotes"][3].update(bid=40000, ask=40001)
    return packet


def receipts(packets):
    return [freeze(p["design"])["receipt"] for p in packets]


def run(packets):
    return compare_panel(packets, receipts(packets))


class StudyPanel(unittest.TestCase):
    def setUp(self):
        self.packets = [cohort("2026-12-16", "AAA", 400),
                        cohort("2026-12-17", "BBB", -100),
                        cohort("2026-12-10", "CCC", -100)]

    def test_one_winner_reverses_both_stability_checks(self):
        panel = run(self.packets)
        self.assertEqual(panel["mean_bps"], Fraction(200, 3))
        self.assertEqual(panel["contrast_issuers"], 3)
        self.assertEqual(panel["contrast_weeks"], 2)
        self.assertEqual(panel["leave_out_week"]["lowest"]["mean_bps"], -100)
        self.assertEqual(panel["leave_out_week"]["highest"]["mean_bps"], 150)
        self.assertEqual(panel["leave_out_issuer"]["lowest"]["removed"], "AAA")
        for key in ("leave_out_issuer", "leave_out_week"):
            self.assertEqual(panel[key]["sign_changes"], 1)

    def test_friday_release_groups_with_next_entry_week(self):
        packets = [cohort("2026-12-11", "AAA", 0), cohort("2026-12-14", "BBB", 100)]
        panel = run(packets)
        self.assertEqual(panel["contrast_weeks"], 1)
        self.assertEqual(panel["leave_out_week"]["unsupported"], 1)
        self.assertIsNone(panel["leave_out_week"]["lowest"])

    def test_repeated_issuer_removed_across_quarters(self):
        packets = [cohort("2026-09-15", "AAA", 200, "2026-08-31"), *self.packets]
        panel = run(packets)
        worst = panel["leave_out_issuer"]["lowest"]
        self.assertEqual((worst["removed"], worst["removed_slots"], worst["mean_bps"]),
                         ("AAA", 2, -100))

    def test_missing_scope_cannot_silently_improve_result(self):
        pins = receipts(self.packets)
        for bad in [self.packets[:-1], self.packets[::-1], []]:
            with self.assertRaises(ValueError):
                compare_panel(bad, pins)
        self.packets[2]["observations"]["quotes"] = []
        panel = compare_panel(self.packets, pins)
        self.assertEqual(panel["status"], "incomplete")
        self.assertEqual(panel["slots"], 3)
        self.assertIsNone(panel["mean_bps"])
        self.assertIsNone(panel["leave_out_week"])
        self.assertEqual(panel["gaps"][0]["issuer"], "CCC")

    def test_cash_and_common_positions_keep_their_weights(self):
        self.packets[1]["observations"]["actuals"][0]["values"]["eps"] = 90
        self.packets[2]["observations"]["actuals"][0]["values"]["sales"] = 200
        panel = run(self.packets)
        self.assertEqual(panel["mean_bps"], Fraction(400, 3))
        self.assertEqual(panel["priced_contrasts"], 1)
        self.assertEqual(panel["leave_out_issuer"]["unsupported"], 1)
        self.packets[0]["observations"]["actuals"][0]["values"]["sales"] = 200
        panel = run(self.packets)
        self.assertEqual(panel["status"], "no_different_entries")
        self.assertIsNone(panel["mean_bps"])

    def test_forbid_duplicate_dates_identity_reuse_and_policy_changes(self):
        with self.assertRaisesRegex(ValueError, "Duplicate release"):
            run(self.packets + [cohort("2026-12-10", "DDD", 10)])
        with self.assertRaisesRegex(ValueError, "Issuer-quarter"):
            run(self.packets + [cohort("2026-12-11", "AAA", 10)])
        for change in [dict(cost_bps=5), dict(missing_range=[-1, 1]), dict(kind="archive")]:
            packets = deepcopy(self.packets)
            packets[1]["design"].update(change)
            with self.assertRaisesRegex(ValueError, "Cannot pool"):
                run(packets)

    def test_three_year_replay_and_every_deletion(self):
        """Cross-check all session windows and aggregates with direct omission."""
        days = []
        start = date(2024, 1, 1)
        summer = [(date(2024, 3, 10), date(2024, 11, 3)),
                  (date(2025, 3, 9), date(2025, 11, 2)),
                  (date(2026, 3, 8), date(2026, 11, 1))]
        short = {"2024-07-03", "2024-11-29", "2024-12-24", "2025-07-03",
                 "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24"}
        for offset in range((date(2027, 1, 1) - start).days):
            day = start + timedelta(days=offset)
            try:
                clocks = session_clock(day.isoformat())
            except ValueError:
                continue
            self.assertLess(day.weekday(), 5)
            days.append(day)
            dst = any(begin < day < end for begin, end in summer)
            hour = 21 - int(dst) - 3 * int(day.isoformat() in short)
            self.assertEqual(iso(clocks.close), f"{day}T{hour}:00:00.000Z")
        self.assertEqual(Counter(day.year for day in days), {2024: 252, 2025: 250, 2026: 251})
        horizon = days + [date(2027, 1, d) for d in (4, 5, 6, 7, 8, 11)]
        packets, expected, weeks = [], [], []
        for i, day in enumerate(days):
            clock = session_clock(day.isoformat())
            self.assertEqual(iso(clock.entry)[:10], horizon[i+1].isoformat())
            self.assertEqual(iso(clock.exit)[:10], horizon[i+6].isoformat())
            weeks.append(horizon[i+1].strftime("%G-W%V"))
            expected.append((i % 7 - 3) * 10)
            packets.append(cohort(day.isoformat(), f"DEMO{i}", expected[-1],
                                  (day - timedelta(days=29)).isoformat()))
        panel = run(packets)
        self.assertEqual(panel["mean_bps"], Fraction(sum(expected), len(days)))
        self.assertEqual(panel["contrast_weeks"], len(set(weeks)))
        for case in panel["leave_out_week"]["cases"]:
            kept = [v for v, week in zip(expected, weeks) if week != case["removed"]]
            self.assertEqual(case["mean_bps"], Fraction(sum(kept), len(kept)))
        for case in panel["leave_out_issuer"]["cases"]:
            i = int(case["removed"].removeprefix("DEMO"))
            self.assertEqual(case["mean_bps"], Fraction(sum(expected) - expected[i], len(days) - 1))
