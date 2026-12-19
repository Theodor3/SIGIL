"""Run the isolated standard-library suite and print the synthetic study to stdout."""
import argparse
from dataclasses import replace
from fractions import Fraction
import json
from pathlib import Path
import sys
import unittest


ROOT = Path(__file__).resolve().parents[2]
TESTS = (
    "cluster_weights", "coverage_bounds", "earnings_fixture", "facility_timing",
    "feed_agreement", "origin_quorum", "shift15_13", "shift15_15", "notice_evidence",
    "quote_replay", "paired_returns", "estimate_gate", "earnings_study", "study_sweeps",
    "session_clock", "earnings_archive", "study_panel",
)
# Regression references only. These are not independently timestamped receipts.
RECEIPTS = {
    0: "0e6c39852aa98f56ebba5af2bfef0b4eed86b33cb37a99ff1c5ab1ab4115945f",
    5: "df92f256e42d52b2e3f0a68f76cd6de089be68023b589b505d130f7b01b61568",
    10: "d78ac08aec298792afab3de09a1512f5a0afe4bffcde31dbe62f8014c320dbfd",
}


def check():
    suite = unittest.TestSuite()
    for name in TESTS:
        cases = unittest.defaultTestLoader.discover(str(ROOT / "tests"), pattern=f"test_{name}.py")
        if not cases.countTestCases():
            raise RuntimeError(f"No tests loaded for {name}")
        suite.addTests(cases)
    result = unittest.TextTestRunner().run(suite)
    if not result.wasSuccessful() or result.skipped:
        raise SystemExit(1)


def scenarios():
    from research.offline.earnings_study import fixture, replay

    trials = []
    for cost, digest in RECEIPTS.items():
        study, events = fixture(cost)
        trials.append(dict(cost_bps=cost, **replay(study, digest, events)))
    study, events = fixture(5)
    events[0] = replace(events[0], exit=None)
    return dict(synthetic=True, trials=trials,
                missing_exit_stress=replay(study, RECEIPTS[5], events))


def display(value):
    if isinstance(value, Fraction):
        return float(value)
    raise TypeError(type(value).__name__)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Print all event details as JSON")
    args = parser.parse_args()
    sys.path.insert(0, str(ROOT))
    check()
    report = scenarios()
    if args.json:
        print(json.dumps(report, default=display, allow_nan=False, indent=2))
        return
    print("SYNTHETIC ONLY | EPS + sales minus EPS | equal cash slots | SPY-relative")
    main_trial = report["trials"][1]
    for row in main_trial["events"]:
        print(f"{row['issuer']}: EPS {row['eps']}, EPS + sales {row['eps_sales']}")
    for rule in ("eps", "eps_sales"):
        result = main_trial[rule]
        print(f"{rule}: {result['entered']}/{main_trial['slots']} entered, "
              f"{result['closed']} closed, {result['unresolved']} unresolved")
    print(f"Priced differences in entry decisions: {main_trial['resolved_contrasts']}")
    for trial in report["trials"]:
        print(f"Round-trip cost {trial['cost_bps']:2d} bp: "
              f"{float(trial['incremental_bps']):+.2f} bp incremental")
    stress = report["missing_exit_stress"]
    low, high = stress["incremental_range_bps"]
    print(f"One-sided missing exit: unknown. Assumed range {float(low):+.2f} to "
          f"{float(high):+.2f} bp across the roster.")


if __name__ == "__main__":
    main()
