# Online data and evidence review

15 December 2026 · Local design and isolated tests. No production changes.

## Handoff and ownership

The active Sigil development chat owns the uncommitted recommendation comparison, signal consumers, Overview panels, offline desk, synthetic options study, tests and this note. The 16:21 UTC handoff in Coordinate Claude Sigil development saw these drafts while they were in progress. Leave the completed CLAUDE.md corrections and the separate review checkout at 8450b6a alone. The existing five-hour coordinator stays in its original thread. No second schedule is needed. Avoid overlapping writers.

The offline evidence is ready for independent code review. First check how the dated Finnhub pair flows through real consumer data structures, whether the two point-in-time policies are explicit enough, and whether removing a now-incomparable observation changes the composite confidence. No change to signal weights or permissions is included. Preserve legacy Haiku inputs and review its direction calculation separately only if requested.

## Main decision

Keep the scheduled collection online. A paused PC can miss a research job without losing the planned observation window. The online worker must have its own entry point and a read-only data identity. Never import the FastAPI application, the scheduler, the broker or a model client to collect prices. Deployments, new spending and any broker-facing work require separate review.

1. An online planner creates a bounded job for a named source, instrument, feed, market session and UTC window. Use an idempotency key and a renewable lease. A second worker must be able to detect an abandoned lease without duplicating a completed window.
2. The collector records event time, provider publication time if known, first receipt, sequence, correction parent, source entitlement, venue, currency, session and instrument identity. Separate company, listing, share class, option contract and underlying IDs. Keep event IDs unique within a feed and session. Retain only licensed fields for the permitted term.
3. Close a batch with the observed interval, missing intervals, duplicate count, age distribution, message count, request and byte counts, clock-offset estimate, and an integrity digest. Report unknown or mismatched clocks separately. Retry transient errors with bounded backoff and jitter. Stop on denied entitlements or repeated bad payloads. Raise an explicit gap if disconnected. A later repair gets a new availability time.
4. Publish an immutable, authorized snapshot manifest and a last-good status. The dashboard reads these projections. It can display a stale badge while new proposals fail closed. A stalled collector needs an independent heartbeat alarm.
5. The PC takes one approved job during an enabled shift or manual Go session. Pause wins. Checkpoint the next unit and stop. Stop after repeated identical failures, excessive memory or an unknown permission. Isolated tests and drafts return a receipt with inputs, code revision, checks and exceptions for independent review. No automatic restarts after a failed batch. The offline HTML queue only controls its own examples.
6. Forecasts, portfolio decisions and order reviews are separate records. Record no action and the reason. Keep Claude approval on the Robinhood path and never infer an order from a proposal. Keep Alpaca history separately keyed by account and reset era. No automatic merger of model and broker cash.

## Why both providers stay

FMP Starter lists 300 calls per minute and 20 GB per trailing 30 days. The current process-local 4.5 calls/second pacer in api/data/fmp.py can consume about 270/minute. A second independent process could exceed the total. A common limiter must account for every job and retry. For the two-stock trial reserve two calls per minute for private, session-appropriate price checks, subject to existing use and terms. Do not pool unmatched trade and quote prices.

The FMP Financial Estimates endpoint under Starter is annual-only. Both this checkout and the cached main adapter select the first annual row and discard the report date. Carry period end and annual frequency for private comparison. Never infer a quarterly consensus from this field. The published earnings calendar and earnings report cycle is 1–2 hours. Use the issuer's actual publication and first receipt for event timing.

The individual FMP agreement restricts redistribution, standalone archives and AI/ML training, evaluation, benchmarking and derived labels. Use a separate private projection subject to the agreement. Keep FMP fields and any downstream derivatives out of training or evaluation manifests, public studies and shared logs. A merged dictionary that has lost its field provenance cannot prove eligibility. Treat existing blended exports as unverified until audited. Check any written agreement for hosted processing, retention and automated use.

Alpaca stock event data would supply the short windows. Check coverage, live/delayed flags, stream limits and storage rights before connecting. Basic real-time equity coverage is IEX. Indicative option quotes cannot establish executable prices. Use synchronized firm bid/ask with size on the authorized feed for spread-cost paper scenarios. Keep missing legs, crossed quotes, stale prices, halts and unavailable contracts as explicit rejections. Nothing here enables a feed.

## First test

A proposed Dec 17, 2026, 15:55–16:55 ET observation window covers NKE, MU and SPY. NIKE expects results around 16:15. Micron scheduled a 16:30 conference call. Get the release independently. Exclude a truncated reaction interval. A one-second grid has at most 10,800 slots. A snapshot is not a raw tick. Track incoming counts, p50/p95/p99 delay, missing and crossed quotes, eligible minutes, bytes and rate-limit responses. A close, a trade and a midpoint represent different quantities.

The offline TypeScript fixture checks each closed time bin and excludes receipts on the upper boundary. The Rust benchmark samples the latest known quote up to two seconds old, allowing carry within its freshness limit. These are two different policies. Compare speed only across implementations of the same policy. The production decision rule should record an explicit cutoff and max age, then wait for the next eligible quote in a prespecified window.

## Research protocol

Pre-register the eligible common-stock universe before the release. Exclude ETFs from company ratios and retain them for benchmarks. Freeze authorized quarterly EPS and revenue estimates at the preceding regular close. Match issuer, fiscal end, currency, scale, split adjustment, accounting basis and receipt. Include after-close events only in the first study. Whenever a required input is missing, abstain and report the reason. Do not fill a hole with a revised historical value.

Primary experiment on the same eligible roster and fixed dollars per slot: compare EPS beats with the subset beating both EPS and revenue. Leave unused slots as cash. At 09:39 ET the next trading day, freeze the decision. Simulate entry at the first valid ask at or after 09:40 within 60 seconds, exit at the corresponding bid five trading sessions later. Match SPY on the same times. Reject missing entries and log the missed opportunity. Unpriced exits stay unresolved and in the denominator with sensitivity bounds. Deduct fees and stress spreads and delayed fills. Test the incremental result with paired entry-week blocks and a separate matched sector/exposure comparison. Record all trials and freeze a new future holdout. Determine required sample size from pilot variance and an economically meaningful minimum before looking at test outcomes.

Use the first events for timing only. Require positive incremental net performance after costs, an uncertainty interval excluding zero, stability outside the largest week and company, and an untouched forward replication before promotion. Record failures. Keep the 63-session sector-relative value versus momentum study independent. Do not combine horizons or tune exits to undo a weak forecast.

For an options comparison, freeze the same underlying forecast, entry and exit. Set one common cash budget with leftover cash, whole contracts only and no borrowing. Compare cash, shares, a long call, a defined-cost call spread and a straddle only if suited to the forecast. A move-size hypothesis requires its own baseline. Record volatility, expiry, trading hours, assignment, dividends, fees, synchronized executable size and exits. No contract within budget means no fill. The QuantLib example holds different amounts and is only a sensitivity check.

## Release notes and boundaries

- Local df36ec5 and cached origin/main 672e67a differ by 81 subsequent upstream commits. No fetch or integration here. The cached branch already fixes a local PEG-to-forward-P/E mapping. Review that history before any port.
- July 10 commits 2dee36d and 5cfe817 cover fill reconstruction and reset history. July 10, 36b6854 and July 29, dab67d7 affect cadence and treatment of ungraded trades. Portfolio and Performance are views of related history. Reconcile only after checking conflicts, matching accounts, establishing reset boundaries and preserving originals. Even the execution-quality read handler can reconcile orders. This review used source only.
- The offline rating fixtures compare ordinary and strong categories on both dates. A changed coverage count is not a verified analyst action. Existing Haiku fields and prompts stay untouched. A pending local change affects two signal consumers if adopted. Audit the cached scorer, the separate Haiku comparison and historical timing before using results.
- API source review found 484 stock seeds and 20 ETF seeds. An explicit type field is still required. Review the eligible set before the top-20 cut, retained capital and pending orders. These offline checks do not alter orders or weights.

## Six invented earnings cases

Claude Opus 5.5 Medium supplied an illustrative case where the revenue filter drops a winner. Its initial comparison included a short and unmatched clocks. The coordinator's local research/offline/earnings_fixture.py excludes both, requires matching quote timestamps inside a 60-second entry window and keeps one missing market exit unresolved in both rules. The cases use fictional session labels and relative time. They cannot measure the availability of live forecasts, holidays, liquidity or commissions.

In the only resolved case that separates the rules, 200 shares rise from $50 to $52. SPY rises from $400 to $404. The shares gain $400 before fees, or $300 over the matched $10,000 benchmark. A sales miss keeps the challenger in cash. Its incremental benchmark-relative result is therefore negative $300 in the fixture. The common unresolved exposure cancels only in the paired difference. Neither strategy has a complete standalone result. Real study inputs must independently meet the earlier data requirements.

## Local verification

Run the isolated tests in a checkout using an existing development environment. They do not start services.

```text
python -I -B -c "import sys,unittest;sys.path.insert(0,'.');s=unittest.TestSuite(unittest.defaultTestLoader.discover('tests',pattern=n) for n in ('test_recommendations.py','test_earnings_fixture.py'));sys.exit(not unittest.TextTestRunner().run(s).wasSuccessful())"
node --test web/tests/reviewChecks.test.mjs web/tests/reviewDesk.test.mjs
web\node_modules\.bin\tsc.cmd --noEmit -p web/tsconfig.json
```

With QuantLib 1.44 available in a disposable environment, run research/offline/option_scenarios.py and save standard output as quant.json outside the repository. With the existing web dependencies, run node web/scripts/build-review.mjs <external-output.html> <quant.json>. Omit personal snapshots in shared builds. The optional third input is a private saved summary and becomes part of the file. Browser JavaScript is required for controls. Loopback display gating is a convenience and provides no authentication.

## References

- [FMP coverage by plan](https://site.financialmodelingprep.com/pricing-plans), [refresh cycles](https://site.financialmodelingprep.com/developer/docs/cycle-times-stable), [individual agreement, Parts B and C](https://site.financialmodelingprep.com/terms-of-service)
- [Alpaca feed coverage](https://docs.alpaca.markets/us/docs/about-market-data-api), [stock events](https://docs.alpaca.markets/us/docs/real-time-stock-pricing-data), [indicative options](https://docs.alpaca.markets/us/docs/historical-option-data)
- [NIKE release notice](https://investors.nike.com/news-events/press-releases/detail/580/nike-inc-announces-second-quarter-fiscal-2027-earnings-and-conference-call), [Micron call notice](https://investors.micron.com/news/press-release/2026/Micron-Technology-to-Report-Fiscal-First-Quarter-Results-on-December-17-2026/default.aspx)
- [Revenue surprise evidence](https://rpc.cfainstitute.org/research/financial-analysts-journal/2006/post-earnings-announcement-drift-the-role-of-revenue-surprises), [counterevidence on drift](https://ideas.repec.org/p/osf/socarx/z7k3p.html), [multiple testing](https://www.nber.org/papers/w20592)
