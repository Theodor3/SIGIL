from dataclasses import replace
from datetime import datetime, timedelta, timezone
from itertools import permutations
import unittest

from research.offline.facility_timing import Guidance, Notice, snapshot
from research.offline.notice_evidence import Alias, alias_map, labeled_notice, notice_origins, restart_claim
from research.offline.paired_returns import coverage


class NoticeEvidence(unittest.TestCase):
    def test_labels_pass_through_existing_timing_checks(self):
        base = datetime(2026, 1, 1, tzinfo=timezone.utc)
        def at(minute):
            return base + timedelta(minutes=minute)

        guidance = [Guidance(at(8), at(10), at(12))]
        n = Notice(at(14), at(12), at(10), at(12))
        for text, expected in [("Unit Z restart was completed.", "confirmed"),
                               ("Unit Z restart scheduled for Tuesday.", "planned"),
                               ("Unit Z has not restarted.", "withheld"),
                               ("Unit Z production has started.", "withheld"),
                               ("Unit Z might have restarted.", "withheld")]:
            row = labeled_notice(n, text)
            self.assertEqual(snapshot(guidance, [row], at(13))["state"], "planned")
            self.assertEqual(snapshot(guidance, [row], at(14))["state"], expected)
        late = labeled_notice(replace(n, actual_end=at(13)), "Restart completed.")
        self.assertEqual(snapshot(guidance, [late], at(14))["reason"], "actual_after_publication")

    def test_only_an_explicit_completed_claim_qualifies(self):
        examples = ["Restart expected Friday.", "Restart has not occurred.",
                    "Restart completed.", "First batch produced.",
                    "Restart completed? First batch expected.", "No restart completed.", None]
        self.assertEqual(list(map(restart_claim, examples)), [
            "forecast", "negation", "completed_restart", "production_milestone",
            "unknown", "unknown", "unknown"])

    def test_mirrors_and_late_correction(self):
        history = [Alias("A", "x", 1, 2, "one"), Alias("B", "x", 1, 2, "two"),
                   Alias("B", "x", 1, 12, "one"), Alias("B", "x", 7, 9, "three")]
        a = dict(distributor="A", origin="x", uid="n", received=8, rev=1, value=7)
        b = dict(a, distributor="B")
        for order in permutations(history):
            self.assertEqual(notice_origins([a, b], order, 6, 11)["state"], "confirmed")
            self.assertEqual(notice_origins([b, a, b], order, 6, 12)["n_origins"], 1)
            self.assertEqual(alias_map(order, 7, 12)["B", "x"], "three")
            self.assertEqual(notice_origins([a, b, dict(b, received=13, value=0)],
                                            order, 6, 13)["state"], "disputed")

    def test_unknown_or_ambiguous_latest_does_not_restore_an_old_vote(self):
        a = dict(distributor="A", origin="x", uid="n", received=8, rev=1, value=7)
        b = dict(a, distributor="B")
        names = [Alias("A", "x", 0, 0, "one"), Alias("B", "x", 0, 0, "two")]
        late = dict(a, rev=2, origin="z", received=11)
        self.assertEqual(notice_origins([a, b, late], names, 1, 10)["value"], 7)
        self.assertEqual(notice_origins([a, b, late], names, 1, 11)["state"], "unmapped")
        for change in [replace(names[1], identity="other"),
                       replace(names[1], learned=10, identity=None)]:
            self.assertEqual(notice_origins([a, b], names + [change], 1, 10)["state"], "unmapped")

    def test_pair_coverage_uses_as_of_identities(self):
        history = [Alias("A", "Rose", 0, 0, "1"), Alias("A", "Fern", 0, 0, "2"),
                   Alias("B", "Rosa", 0, 0, "1"), Alias("B", "Ivy", 0, 0, "3"),
                   Alias("B", "Ash", 0, 0, "4"), Alias("A", "Rosie", 0, 0, "1"),
                   Alias("B", "Fern", 0, 11, "2")]
        for cutoff, paired in [(10, {"1"}), (11, {"1", "2"})]:
            result = coverage(["1", "2", "3"], alias_map(history, 1, cutoff),
                              ["Rose", "Rosie", "Fern"], ["Rosa", "Ivy", "Ash", "Fern"])
            self.assertEqual(result.paired, paired)
            self.assertEqual(result.unknown, {("B", "Fern")} if cutoff == 10 else set())
            self.assertEqual(result.outside, {"4"})
            self.assertEqual(result.left_only, {"2"} - paired)
            self.assertEqual(result.right_only, {"3"})
