# Event replay • 15 December 2026

This is a standalone, offline experiment. The sales, sources, forecasts, company and quote tape are invented. It tests what information a researcher could see at each decision time. It cannot measure returns or predict a price. No application configuration, network, database file or broker is used.

## Reproduce it

From the project root, use a disposable Python environment with DuckDB 2.0.1 and a separate copy of the official lightweight-charts 5.4.0 package. The builder checks the SHA-256 of the standalone distribution. Its chart_dir argument points to the package directory containing LICENSE and dist. Use a new destination outside the project.

~~~text
python -I -B research/offline/build_replay.py <chart_dir> <destination.html>
node research/offline/check_replay.mjs <destination.html>
python -I -B -c "import sys,unittest;sys.path.insert(0,'.');s=unittest.TestSuite(unittest.defaultTestLoader.discover('tests',pattern=n) for n in ('test_receipt_replay.py','test_feed_agreement.py'));sys.exit(not unittest.TextTestRunner().run(s).wasSuccessful())"
~~~

The built file contains all 181 snapshots. Open it locally with JavaScript enabled. The display and CSV obey the selected time. A user who inspects the HTML source can see the entire fixture. This is unsuitable as a blinded test or as an access control.

## Review sequence

| New York clock | Check |
| --- | --- |
| 16:01:03 | Feed A has published. Sales remain unknown until receipt at 16:01:08. |
| 16:01:13 | Two sources disagree about the first version. Neither has confirmed sales. |
| 16:01:25 | A stale quote blanks the headline. A gap in the candle history remains visible. |
| 16:01:37 | A still shows $123 million against a frozen $130 million forecast. |
| 16:01:38 | A receives $145 million. The other feed has yet to corroborate the correction. |
| 16:01:40 | Two sources now report $145 million for revision 2. |
| 16:01:43–45 | An older revision and a different currency leave confirmation intact. |
| 16:01:46 | A conflicting record reuses an ID. Confirmation is withdrawn for new decisions. |

Compare 1, 5, 15 and 60 seconds at the same instant. The chart uses event time in a half-open interval. Receipt must precede the close. A decision snapshot accepts arrivals exactly at its cutoff. Quotes expire once event age exceeds 2,000 ms. Repeated deliveries cannot backfill a closed bar. The CSV has one row per closed interval and a separate decision row. Sales and quote snapshots there follow feed A. No cross-feed verdict is silently substituted for those values.

## Limits and next gate

The primary feed has one reporting period with ordered publication times. Its fixture rejects ambiguous records together. The discrepancy panel uses a separate, time-aware rule so an ID conflict affects only decisions after the changed payload is seen. The shadow comparison requires a common issuer revision, comparable period, basis, unit, currency and distinct source origins. A late delivery does not create another vote.

The independent Cursor Grok audit checked delayed originals, receipt equality, quote expiry, duplicate messages and conflicting revisions. Test fixtures use physically possible publication and receipt timestamps. One independent comparison deliberately has feed B receive revision 2 before A. In the visual demo A receives it first. Both orders should pass.

Grok proposed keeping confirmation and logging the changed ID separately. This prototype withdraws confirmation from that instant because the fixture cannot establish which value from B is authentic. Both claims remain visible, and earlier snapshots retain their original status. The regression test checks both conflicting values as well as the headline.

Before a provider pilot, establish original source lineage and revision identity. Two distributors may copy a single upstream record. Store the original input, receipt history, rejected rows and reason for each exclusion. An unresolved discrepancy should stay visible for review. No part of this experiment changes live ranking or order behavior.
