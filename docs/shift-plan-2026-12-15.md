# Sigil catalyst lab | 15 December 2026

**First handoff** — Reproduce the restart timing gap in an offline fixture. In cached `origin/main:swarm/facility_tracker.py`, publication bounds the start of the actual interval, but only receipt bounds its end. For a precise report of a completed restart require `a <= b <= publication <= receipt <= cutoff`. Receipt controls visibility. The notice does not establish the first public disclosure.

## Eleven independent tasks

Astra Plan defines each fixture and checks for leakage. Astra Build alone writes the local Python module and tests. In parallel, Grok plans a separate approach and builds a standalone synthetic implementation with tests each round, returned in chat or cloud scratch only. Bionic labels examples and Claude checks study assumptions. The coordinator owns dispatch, comparison, integration and independent replay. Each row can proceed on its own.

## Today's rounds (ET)

Row 1 is underway. Grok has already started row 5 as `source_quorum`. Collect that result once and compare it at 16:00. Never dispatch a duplicate.

| Check | 13:00 | 14:00 | 15:00 | 16:00 | 17:00 | 18:00 | 19:00 | 20:00 | 21:00 | 22:00 |
|---|---|---|---|---|---|---|---|---|---|---|
| Row | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |

At each check, collect prior work and assign only idle workers. Allow 5 minutes for cases, 35 for parallel builds and 20 for verification. At 22:00 use 5, 25 and 30 minutes respectively. If busy, keep the existing assignment. If absent, record the gap and proceed with available workers. Defer uncovered work without starting another writer. **No new dispatch from 22:30.** Verify and hand off by **23:00 ET**, then stop. No automatic rollover.

| # | Planning input and reviewer | Build handoff | Offline acceptance |
|---|---|---|---|
| 1 | Restart report, UTC minutes. Guidance known at 08, publication 12, receipt 14 | `facility_timing` snapshot | At 14 accept [10,12] and [12,12]. Withhold [10,13], [13,13], [10,15], [12,10] and publication 15. At 13 the report is invisible. |
| 2 | Precision, same report | `notice_precision` reason codes | Remove publication, give only its date, then give only the actual date. All three stay out of intraday analysis. Preserve missing vs coarse precision. |
| 3 | Milestones, Bionic | `restart_claims` labeled examples | Only a completed restart qualifies. Keep forecasts, negations and separate production milestones distinct. |
| 4 | Guidance history, actual starts at 10 | `guidance_history` selected revision IDs | v1 known at 06, v2 at 09, v3 at 10. Select v2 even after a v1 redelivery at 11. A different unit cannot replace v2. |
| 5 | Origin and conflict, see [event replay](event-replay.md) | `notice_origins` vote history | Two mirrors of X count once. Matching Y gives two origins. A changed payload reusing Y's ID withdraws agreement at receipt. Earlier snapshots stay unchanged. |
| 6 | Quote boundaries, Grok | `quote_boundaries` bar and snapshot table | In [0,60) accept event/receipt 0/0 and 59/59. Exclude 59/60 and 60/60. Both excluded quotes are visible to a decision at 60. Test each alone. |
| 7 | Quote quality, milliseconds | `quote_quality` exclusion counts | For synchronized valid quotes accept age 2000. Reject 2001, bid 102 over ask 101, and unmatched benchmark time with separate reasons. |
| 8 | Estimate eligibility, prior close at 0 | `estimate_gate` eligibility table | A matching quarterly estimate received at 0 qualifies. Reject +1, annual frequency, missing fiscal end and currency mismatch separately. |
| 9 | Frozen study, see [research protocol](online-data-and-evidence.md#research-protocol) | `study_freeze` manifest and exception list | Freeze A/B, horizon 5 and cutoff 100. Arrival C at 101 and a proposed horizon 3 cannot change the original digest or restart the study. Log both. |
| 10 | Exit accounting, Claude | `exit_audit` paired results | Missing exit on one side leaves the difference unknown. Identical positions missing the same exit cancel only in the difference. Keep both standalone totals unresolved. |
| 11 | Coverage selection, Claude | `coverage_audit` roster reconciliation | Four fixed slots. One closed, one missing estimate, one missing entry and one unresolved exit yield 2/4 entered and 1/4 closed. Retain all four IDs. |

## Synthetic review prompts

The coordinator sends only invented cases with the prompt. No account data, project files or browsing.

- **Bionic** — “Label these invented Unit Z statements as forecast, negation, completed restart or production milestone. ‘Restart expected Friday.’ ‘Restart has not occurred.’ ‘Restart completed.’ ‘First batch produced.’ Return four labels in order.”
- **Grok** — “For the attached synthetic case, state your approach, then return standalone standard-library Python with unittest cases and one extra counterexample. Use chat or cloud scratch only. Separate observed test results from predictions.”
- **Claude** — “Four fictional slots have one close, one missing estimate, one missed entry and one missing exit. Give entry and close fractions on the frozen roster. Contrast identical unpriced exposures with one-sided missing exits. List what remains unknown.”

## Daily handoff

Use `research/offline/<name>.py` when needed and `tests/test_<name>.py` for the local fixture. From the repository root substitute the exact test filename below.

```text
python -I -B -c "import sys,unittest;sys.path.insert(0,'.');s=unittest.defaultTestLoader.discover('tests',pattern='test_facility_timing.py');sys.exit(not (s.countTestCases() and unittest.TextTestRunner(verbosity=2).run(s).wasSuccessful()))"
```

Return paths or scratch reference, command, test count and observed results. The coordinator inspects Grok's code before isolated replay, compares both outputs on identical fixtures and records the first mismatch or missing check. Keep failures open. Pause stops dispatch. Stop the affected row on overlapping edits, missing dependencies, unclear permission or repeated identical failure. No live data, paid calls, production edits, Git writes or new schedules.
