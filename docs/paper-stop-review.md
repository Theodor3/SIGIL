# Paper order review and restart safeguards

## Evidence as of December 28, 2026

- October 5 was followed by 16 market sessions without orders. The October 28
  [storage investigation](../research/alpha/ARCHIVE-AND-STORAGE-FINDINGS.md)
  documented 99% volume use and SQLite write failures. A scheduler completion
  log did not guarantee that the refresh committed.
- Order activity returned October 28–30. Every order in that group filled.
  Alpaca then showed no new orders in the following 38 sessions through
  December 24. July's expired limits were separate. No account exports belong in Git.
- The [November 3 console observation](RECOVERED_DAILY_RELEASE_20261103.md)
  records pipeline on and automatic rebalancing off. The scheduler checks
  these separately. Continued scoring alone cannot send orders. No saved
  change event identified who changed the flag or the exact time.
- The separate Claude workflow involved another account. See the
  [November 10 review](research/COMBINED-REVIEW-20261110.md).
  A storage failure before subsequent fills does not prove the cause of
  the later gap. The ledger defect alone does not explain missing orders either.

## Safeguards

An unsuccessful refresh blocks the rest of its cycle. New orders save a
client ID before submission. Reconciliation uses confirmed cumulative quantity
and average price, and applies increments alongside their ledger watermark.
Unknown acknowledgements pause execution. Reconciliation queries the saved ID
without automatically retrying an order. Mismatches require a review of the
broker's fills before further action. No historical bookkeeping is rewritten.
Quote-only manual closes and legacy rebuilds over version 3 are blocked.

The paper league reads a fixed IEX roster independently, even with the portfolio
scheduler off. No trades, balances, account IDs or API keys are inputs to the
competition. The dashboard shows the expected and received session separately
from the account's configuration. No research score enables order routing.
