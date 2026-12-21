from dataclasses import FrozenInstanceError, replace
from fractions import Fraction
from itertools import permutations
import unittest

from research.offline.earnings_fixture import examples, outcome
from research.offline.earnings_study import fixture, replay
from research.offline.estimate_gate import Numbers
from research.offline.study_freeze import Study


class StudyFreeze(unittest.TestCase):
    def setUp(self):
        self.study, self.events = fixture()
        self.receipt = self.study.digest()

    def test_each_protocol_change_breaks_original_receipt(self):
        s = self.study
        revised = replace(s.estimates[0], values=Numbers(105, 100))
        for change in (dict(horizon=3), dict(cost_bps=7), dict(max_age_ms=2001),
                       dict(missing_range=(-100, 400)), dict(frozen_at=2),
                       dict(first_outcome=19), dict(cutoff=1), dict(roster=s.roster[::-1]),
                       dict(estimates=(revised, *s.estimates[1:]))):
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "frozen receipt"):
                replay(replace(s, **change), self.receipt, self.events)
        with self.assertRaises(FrozenInstanceError):
            s.horizon = 3

    def test_estimate_redelivery_or_reordering_cannot_change_digest(self):
        estimates = self.study.estimates
        for order in permutations(estimates):
            other = replace(self.study, estimates=order + (order[0],))
            self.assertEqual(other.digest(), self.receipt)

    def test_reject_invalid_clock_roster_cost_forecasts_and_range(self):
        s = self.study
        invalid = (dict(roster=()), dict(roster=list(s.roster)), dict(cost_bps=True),
                   dict(frozen_at=-1), dict(frozen_at=20), dict(first_outcome=101),
                   dict(missing_range=(1, -1)), dict(horizon=0),
                   dict(roster=(*s.roster, replace(s.roster[0], basis="GAAP"))),
                   dict(estimates=(replace(s.estimates[0], received=1),)))
        for change in invalid:
            with self.subTest(change=change), self.assertRaises(ValueError):
                replace(s, **change)

    def test_late_arrival_and_horizon_change_remain_exceptions(self):
        a, b, c, _ = self.study.roster
        s = Study((a, b), cutoff=100, frozen_at=100, first_outcome=120)
        before = s.digest()
        self.assertEqual(s.exceptions([(c, 101)], 3),
                         (("late_or_undated", "CCC"), ("horizon_change", 3)))
        self.assertEqual(s.digest(), before)
        self.assertEqual(s.roster, (a, b))


class EarningsStudy(unittest.TestCase):
    def setUp(self):
        self.study, self.events = fixture()
        self.receipt = self.study.digest()

    def test_four_slots_and_one_unresolved_shared_exit(self):
        result = replay(self.study, self.receipt, self.events)
        self.assertEqual(result["slots"], 4)
        self.assertEqual([e["eps"] for e in result["events"]],
                         ["closed", "missing_estimate", "no_entry", "unresolved"])
        self.assertEqual(result["events"][2]["entry_rejections"]["benchmark_time_mismatch"], 1)
        self.assertEqual(result["eps"], dict(entered=2, closed=1, unresolved=1, mean_net_bps=None))
        self.assertEqual(result["eps_sales"], dict(entered=1, closed=0, unresolved=1, mean_net_bps=None))
        self.assertEqual(result["shared_unpriced"], 1)
        self.assertEqual(result["different_entries"], 1)
        self.assertEqual(result["resolved_contrasts"], 1)
        self.assertEqual(result["unresolved_differences"], 0)
        self.assertEqual(result["incremental_bps"], Fraction(-295, 4))
        self.assertEqual(result, replay(self.study, self.receipt, reversed(self.events)))

    def test_cost_sensitivity_against_old_fixture(self):
        _, _, excess_cents = outcome(examples()[0], False)
        self.assertEqual(excess_cents, 30_000)
        for cost in (0, 5, 10):
            s, events = fixture(cost_bps=cost)
            result = replay(s, s.digest(), events[:1])
            self.assertEqual(result["eps"]["mean_net_bps"], (excess_cents / 100 - cost) / 4)
            self.assertEqual(result["incremental_bps"], Fraction(cost - 300, 4))
            self.assertEqual(result["eps_sales"]["mean_net_bps"], 0)
            self.assertEqual(result["events"][1]["eps"], "missing_event")

    def test_missing_only_on_one_side_keeps_difference_unknown(self):
        events = [replace(self.events[0], exit=None), *self.events[1:]]
        result = replay(self.study, self.receipt, events)
        self.assertEqual(result["unresolved_differences"], 1)
        self.assertEqual(result["resolved_contrasts"], 0)
        self.assertIsNone(result["incremental_bps"])
        self.assertEqual(result["incremental_range_bps"], (-125, 125))
        self.assertIsNone(result["eps"]["mean_net_bps"])
        self.assertIsNone(result["eps_sales"]["mean_net_bps"])

    def test_exclude_unknown_duplicate_or_changed_identity(self):
        a = self.events[0]
        for bad in (a, replace(a, target=replace(a.target, currency="EUR"))):
            with self.assertRaises(ValueError):
                replay(self.study, self.receipt, [*self.events, bad])

    def test_decision_deadline_and_horizon(self):
        a = self.events[0]
        for change, want in [(dict(received=100), "closed"),
                             (dict(received=101), "invalid_release_clock"),
                             (dict(release=19), "invalid_release_clock"),
                             (dict(received=19), "invalid_release_clock"),
                             (dict(entry=replace(a.entry, offset=1)), "no_entry"),
                             (dict(exit=replace(a.exit, offset=4)), "unresolved")]:
            result = replay(self.study, self.receipt, [replace(a, **change)])
            self.assertEqual(result["events"][0]["eps"], want)

    def test_missing_event_does_not_shrink_roster(self):
        result = replay(self.study, self.receipt, [])
        self.assertEqual(result["slots"], 4)
        self.assertEqual(result["eps"]["entered"], 0)
        self.assertEqual(result["resolved_contrasts"], 0)
        self.assertEqual([e["eps"] for e in result["events"]], ["missing_event"] * 4)
