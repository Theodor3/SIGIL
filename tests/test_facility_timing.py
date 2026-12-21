"""Pure synthetic UTC replay tests. No application imports."""
from dataclasses import replace
from datetime import datetime, timedelta, timezone
import unittest

from research.offline.facility_timing import Guidance, Notice, demo, snapshot


def at(hour):
    return datetime(2026, 1, 2, hour, tzinfo=timezone.utc)


PLAN = Guidance(at(8), at(10), at(12))
NOTICE = Notice(at(14), at(12), at(10), at(12))


class FacilityTiming(unittest.TestCase):
    def test_publication_and_receipt_bounds(self):
        for a, b, p, r, reason in [
            (10, 12, 12, 14, None),
            (12, 12, 12, 12, None),
            (10, 13, 12, 14, "actual_after_publication"),
            (13, 13, 12, 14, "actual_after_publication"),
            (10, 15, 12, 14, "actual_after_receipt"),
            (12, 10, 12, 14, "reversed_actual"),
            (10, 12, 15, 14, "publication_after_receipt"),
            (8, 12, 12, 14, "no_prior_guidance"),
        ]:
            with self.subTest(a=a, b=b, p=p, r=r):
                notice = Notice(at(r), at(p), at(a), at(b))
                before = at(r) - timedelta(microseconds=1)
                self.assertEqual(snapshot([PLAN], [notice], before), snapshot([PLAN], [], before))
                value = snapshot([PLAN], [notice], at(r))
                self.assertEqual(value["reason"], reason)
                self.assertEqual(value["state"], "withheld" if reason else "confirmed")
                self.assertEqual(value["relation"], None if reason else "within_announced_window")
                self.assertEqual(value, snapshot([PLAN], [notice], at(20)))

    def test_closed_intervals(self):
        for a, b, relation in [
            (9, 9, "earlier"), (13, 14, "later"),
            (10, 10, "within_announced_window"), (12, 12, "within_announced_window"),
            (9, 10, "overlap_indeterminate"), (12, 13, "overlap_indeterminate"),
            (9, 14, "overlap_indeterminate"),
        ]:
            with self.subTest(a=a, b=b):
                notice = Notice(at(14), at(14), at(a), at(b))
                value = snapshot([PLAN], [notice], at(14))
                self.assertEqual((value["state"], value["relation"]), ("confirmed", relation))

    def test_no_invented_timestamps_or_confirmations(self):
        for changes, state, reason in [
            (dict(kind="planned"), "planned", None),
            (dict(kind="planned", published_at=at(15)), "withheld", "publication_after_receipt"),
            (dict(kind="rumor"), "withheld", "unconfirmed_notice"),
            (dict(published_at=None), "withheld", "imprecise_time"),
            (dict(actual_start=None), "withheld", "imprecise_time"),
            (dict(actual_end=None), "withheld", "imprecise_time"),
            (dict(quality="date_only"), "withheld", "imprecise_time"),
        ]:
            with self.subTest(changes=changes):
                value = snapshot([PLAN], [replace(NOTICE, **changes)], at(14))
                self.assertEqual((value["state"], value["reason"], value["relation"]),
                                 (state, reason, None))

    def test_guidance_freezes_strictly_before_actual_lower_bound(self):
        plans = [PLAN, Guidance(at(9), at(15), at(16), 2),
                 Guidance(at(10), at(11), at(12), 3), Guidance(at(13), at(9), at(9), 4)]
        for hour, state, revision in [(7, "unavailable", None), (8, "planned", 1),
                                      (13, "planned", 4), (14, "confirmed", 2)]:
            with self.subTest(hour=hour):
                value = snapshot(plans, [NOTICE], at(hour))
                self.assertEqual((value["state"], value["guidance_revision"]), (state, revision))
                self.assertEqual(value, snapshot(plans[::-1], [NOTICE], at(hour)))
        self.assertEqual(snapshot(plans, [NOTICE], at(14))["relation"], "earlier")
        self.assertEqual(snapshot([], [NOTICE], at(14))["reason"], "no_prior_guidance")
        conflict = replace(PLAN, target_start=at(9))
        self.assertEqual(snapshot([PLAN, conflict], [NOTICE], at(14))["reason"],
                         "conflicting_guidance")
        bad = replace(PLAN, target_start=at(13))
        self.assertEqual(snapshot([bad], [NOTICE], at(14))["reason"], "reversed_target")

    def test_revisions_conflicts_and_reprints(self):
        amendment = Notice(at(16), at(15), at(10), at(16), 2)
        tape = [NOTICE, replace(NOTICE, received_at=at(15)), amendment,
                replace(NOTICE, received_at=at(17)),
                replace(amendment, received_at=at(18), actual_end=at(14))]
        for hour, revision, reason in [(14, 1, None), (15, 1, None),
                                       (16, 2, "actual_after_publication"),
                                       (17, 2, "actual_after_publication"),
                                       (18, 2, "conflicting_notices")]:
            with self.subTest(hour=hour):
                value = snapshot([PLAN], tape, at(hour))
                self.assertEqual((value["notice_revision"], value["reason"]), (revision, reason))
                self.assertEqual(value, snapshot([PLAN], tape[::-1], at(hour)))
                visible = [n for n in tape if n.received_at <= at(hour)]
                self.assertEqual(value, snapshot([PLAN], visible, at(hour)))
        premature = replace(NOTICE, received_at=at(11))
        for notices in ([premature, NOTICE], [NOTICE, premature]):
            self.assertEqual(snapshot([PLAN], notices, at(14))["reason"], "publication_after_receipt")

    def test_aware_timestamps_and_no_validation_leaks(self):
        naive = at(11).replace(tzinfo=None)
        offset = timezone(timedelta(hours=-5))
        shifted = replace(NOTICE, published_at=at(12).astimezone(offset))
        self.assertEqual(snapshot([PLAN], [shifted], at(14).astimezone(offset)),
                         snapshot([PLAN], [NOTICE], at(14)))
        for changes in [dict(published_at=naive), dict(actual_end=naive), dict(revision=0)]:
            with self.subTest(changes=changes):
                bad = replace(NOTICE, **changes)
                self.assertEqual(snapshot([PLAN], [bad], at(13)), snapshot([PLAN], [], at(13)))
                with self.assertRaises(ValueError):
                    snapshot([PLAN], [bad], at(14))
        for plans, notices, cutoff in [
            ([PLAN], [], naive), ([replace(PLAN, recorded_at=naive)], [], at(14)),
            ([PLAN], [replace(NOTICE, received_at=naive)], at(14)),
        ]:
            with self.assertRaises(ValueError):
                snapshot(plans, notices, cutoff)

    def test_january_delayed_receipt_replay(self):
        before, received, corrected = demo()
        self.assertEqual(before, dict(as_of="2026-01-09T11:00:00+00:00", state="planned",
                                      reason=None, relation=None, guidance_revision=1,
                                      notice_revision=None))
        self.assertEqual(received["reason"], "actual_after_publication")
        self.assertEqual((corrected["state"], corrected["relation"]), ("confirmed", "earlier"))
