# Offline earnings study

This replay uses four invented issuer-quarters to check how Sigil compares two rules.
The baseline enters after a quarterly earnings-per-share beat. The second rule also
requires a revenue beat. Both use the same price observations, benchmark and budget.
Only one priced decision differs in this fixture. It cannot establish profitability.

## Reproduce the run

From the checkout root with Python 3.11 or newer, run either command.

```powershell
python -I -B -S research/offline/run_study.py
python -I -B -S research/offline/run_study.py --json
```

On the original Windows checkout the Python Store alias was inaccessible. The
following command worked with the bundled Python 3.12 interpreter.

```powershell
& "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -I -B -S research/offline/run_study.py
```

The runner executes an explicit list of standard-library tests before printing
results. Test output goes to stderr. The JSON option prints per-event decisions,
quote rejections, entry sizes, returns, frozen digests and stress results to stdout.
It never imports the backend. The optional DuckDB replay and application-level
recommendation tests are outside this suite.

## Read the result

Each slot starts with $10,000. An unfilled slot stays in cash. The comparison
subtracts the baseline's SPY-relative return from the second rule's SPY-relative
return. Each rule matches SPY to the amount invested and keeps leftover cash flat.
The cost assumption applies once to stock entry notional at exit. The quotes
already include the spread.

| Slot | EPS only | EPS and revenue | Effect on the comparison |
| --- | --- | --- | --- |
| AAA | Closed | Cash | The second rule skips the only priced winner |
| BBB | Missing estimate | Missing estimate | Both keep cash |
| CCC | Missed entry | Missed entry | Stock and benchmark clocks differ |
| DDD | Unresolved | Unresolved | Identical holdings cancel only in the difference |

At 5 basis points in costs, AAA earns $400 less $100 of matched SPY gains
and $5 of costs. Skipping that $295 adds a difference of −73.75 basis points
across $40,000. Both standalone totals remain unknown because DDD has no exit.
When AAA's exit is also missing, the difference becomes unknown. Assuming a net
return between −500 and +500 basis points for the missing leg gives an interval
of −125 to +125 basis points across the four slots. This is a sensitivity range.
It has no statistical confidence level.

## Contracts and limits

- `notice_evidence.py` handles a small, controlled vocabulary. The caller must identify
  the unit first. Alias histories use both effective time and the time a mapping
  became known. An ambiguous newest source cannot supply an independent vote.
- `quote_replay.py` closes bars on a half-open interval. A decision at the endpoint
  can use a receipt exactly at that instant. A pre-event close must already have
  arrived strictly before the event. The study attempts entry and exit during the
  first 60 seconds from 09:40 in the specified sessions. It requires synchronized
  stock and benchmark sides at most 2,000 milliseconds old and rejects locked
  or crossed books. Each failed attempt records its first rejection reason.
- `estimate_gate.py` accepts a valid estimate received exactly at the prior close.
  Select the highest eligible revision of a single consensus series per target.
  Conflicting revisions and withdrawals have separate reasons. Quotes use their own
  millisecond clocks. Release times use synthetic ticks from the prior close to a
  decision 100 ticks later.
- `study_freeze.py` binds the roster, estimates, time limits, costs, missing-return
  assumptions and protocol to a SHA-256 digest. The pinned values in `run_study.py`
  catch changed fixtures. They cannot prove a real-world freeze time. Changes to
  the protocol require a version change and separate review before replacing any
  reference digest.
- `paired_returns.py` counts overlapping identities only once and keeps unresolved
  pairs in the denominator. Only an identical position with the same unpriced mark
  can cancel. Missing prices on unrelated positions remain separate uncertainties.
- `earnings_study.py` ties these earnings checks together. The notice and alias
  checks run independently. No market calendar, liquidity model, live feed or
  historical issuer dataset is included.

Before interpreting any real study, verify archived receipt times, the original
forecast versions, benchmark synchronization and the prespecified holdout.
Report the number of priced decisions where the rules actually differed.
