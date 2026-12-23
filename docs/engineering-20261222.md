# Sigil engineering plan · December 22, 2026

**Keep the current application and measure the time between receipt and a visible result.** The first engineering task is to make a missed release, stale score or failed refresh obvious. Rewriting the API will not fix those problems.

## What the local benchmark established

The desktop ran the same one-pass algorithm in Node and Rust on synthetic, receipt-ordered data. A decision sees the last valid close strictly before its cutoff. The fixture includes late revisions, invalid prices, conflicting duplicates, and updates arriving exactly at decision time. The Rust worker uses an experimental binary interface. The existing Rust reference supplied separate checks on selected rows.

| Workload | Decisions | Node in process | Rust loop only | Rust including transfer |
|---|---:|---:|---:|---:|
| 20 symbols × 2,520 sessions | 50,400 | 0.49 ms | 0.14 ms | 21.60 ms |
| 200 symbols × 2,520 sessions | 504,000 | 5.13 ms | 1.72 ms | 48.66 ms |

The larger job moved 18.9 MB through the pipes. Starting a fresh executable, packing the records, transferring them and decoding the answers cost more than the scan. Both implementations returned identical answers on every batch. For each size, 49 selected decisions on the first symbol also matched the existing Rust reference. Those spot checks repeat the same 49 scenarios at the two sizes.

Medians cover 11 alternating trials after two warmups per size, using Node 26.7.0 and Rust 1.86.0 on Windows x64. The Rust loop includes input parsing and writing the answer buffer. Full Rust timings include a new process per batch. Both sides exclude data generation, sorting, storage, network access and output verification. The fixture assumes sorted inputs with valid clocks and 32-bit integer fields, unlike general 64-bit market timestamps. This experiment compares two implementations of a small operation. It says nothing about measured Python pipeline latency, achievable fill times, or production throughput.

**Decision.** Avoid spawning Rust in the request path. If replay accounts for a substantial share of measured runtime, try an in-process compiled extension or a persistent process reading whole partitions. Compare with a one-pass Python implementation on the same retained data, including conversion and I/O. Retain whichever meets the time and memory budget with less complexity.

## What should run where

```mermaid
flowchart TD
  A["Public release or licensed feed"] --> B["Immutable receipt and timestamps"]
  B --> C{"Identity and timing valid?"}
  C -->|No| D["Quarantine and show reason"]
  C -->|Yes| E["Private Parquet partitions"]
  E --> F["Local DuckDB replay"]
  E --> G["Scheduled Python scoring"]
  F --> H["Evaluation by model version"]
  G --> I["Completed run and scores"]
  I --> H
  I --> J["Read-only API"]
  H --> J
  J --> K["React market and study views"]
```

Run bulk replays and local text extraction on the desktop. Keep the online API, scheduled capture and relational catalog independent of the desktop so a sleeping PC only delays research. Each receipt records the instrument, units, observation interval, publication time, first receipt time, revision, source URL, payload hash and usage rights. A historical report with unknown first availability is useful for description. It cannot establish a historically executable decision.

| Order | Change | Evidence required to proceed |
|---|---|---|
| 1 | Add a single run ID across provider timing, validation, feature calculation, scoring, snapshot write, API and browser render. | Report median and 95th percentile durations, rows accepted and rejected, source age, failure rate, cost and peak memory. Separate wall time from parallel task duration. |
| 2 | Write an immutable run manifest and only then publish its pointer. Add a read-only ranking endpoint paginated by run ID and rank. | The same run ID returns the same rows across pages. A failed refresh leaves the previous result visible with its age. The map states its numerator and denominator. |
| 3 | Keep Python and FastAPI for orchestration. Use SQL for repeatable joins and aggregations. Store private history in partitioned Parquet and query it with DuckDB. | Replaying a frozen input reproduces the row counts, source hashes and decisions. Reject duplicate revisions and missing eligibility times. |
| 4 | For shared access, use a transactional database for run metadata, users, permissions, notes and votes. Keep each heavy replay off the API path. | Restore a backup, simulate a crashed worker, verify one logical result on retry and test user isolation. The review process receives no brokerage credentials. |
| 5 | Move a profiled CPU bottleneck into Rust only if the whole workflow improves. | In shadow mode, compare all accepted and rejected rows, timestamps, ties and outputs. Measure end-to-end time and memory at normal and peak load. Keep a rollback switch. |

Budget these operating limits as planning targets, independent of quoted vendor rates. Reserve $40 for compute and relational storage, $10 for history and backups, $10 for monitoring, and $15 for contingencies. That leaves $25 under a $100 ceiling or $125 under a $200 ceiling for market data and any existing recurring costs. Subtract those commitments before adding a service. Track spend by provider, block optional requests when the allowance is exhausted and keep paid AI off. If the remaining amount does not cover display rights, use private research results or permitted delayed data.

## What a result must prove

```mermaid
flowchart TD
  A["Versioned hypothesis and horizon"] --> B["Freeze eligible universe and baseline"]
  B --> C["Walk forward by decision time"]
  C --> D{"Improves after costs?"}
  D -->|No| R["Retain negative result"]
  D -->|Yes| E{"Fresh quotes and sufficient size?"}
  E -->|No| H["Hold for evidence"]
  E -->|Yes| P["Forward paper observations"]
  P --> F["Compare forecast, execution and outcome"]
  F --> G["Independent review"]
```

- **Ranking.** Save the full eligible cross-section at decision time, including exclusions and delisted names. Report rank information coefficient (Spearman correlation of scores with forward returns), top-minus-bottom quintile spread, turnover and sector concentration. Never estimate whole-market breadth from the top 20. Calculate uncertainty by date blocks to preserve shared market moves and overlapping horizons.
- **Probabilities.** Define the exact event, settlement terms and horizon. Test calibration by forecast bucket and Brier score against a historical base rate and matching market probabilities. An uncalibrated stock ranking cannot be compared directly to a Kalshi quote. Keep the quote spread and fees visible.
- **Incremental value.** Compare a baseline, each individual feature and the combined model on identical dates. Remove overlapping outcomes at split boundaries. Keep failed experiments and record the count of variants tried. A local text model can extract dates and decisions. Verify extraction against primary records before interpreting the results.
- **Capacity.** Record order size divided by observed eligible volume over the same execution window. Also report median daily dollars traded over 20 sessions, spread, top-of-book size and age, unfilled fraction and slippage versus the decision midpoint. For a paper scenario cap size at the smaller of verified available depth and a specified participation fraction times projected window volume. Stress multiple fractions and mark capacity unknown when size or timestamps are missing. Daily volume alone cannot validate a 15-second fill.
- **Collaboration.** A reviewer can save support, reject or uncertain against a specific signal version and attach a dated reason. Keep votes separate from scores. Do not expose private accounts, broker routes or raw vendor data in any shared publication.

## Reproduce the synthetic measurement

From the benchmark directory, use the two commands below. The optional second argument after the worker executable accepts a compiled copy of `research/overnight/rust/prior_close.rs` for reference checks. Omit it to compare only Node and the batch worker. The measurement file records whether reference checks ran.

```powershell
rustc --edition=2021 -C opt-level=3 batch.rs -o batch.exe
node measure.cjs .\batch.exe .\prior-close.exe
```
