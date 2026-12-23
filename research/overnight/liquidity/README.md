# How much was actually quoted?

December 22, 2026. Ten books were captured at 08:28:27–08:28:30 UTC and again at 08:29:32–08:29:35 UTC. The batches were separated by 61.252 seconds. Nine contracts had visible offers and six showed both sides. Each response body matched its earlier checksum even though HTTP and receipt timestamps advanced. This cannot establish that every quote persisted between observations.

The first March 2027 contract for an upper Fed target above 4.25% showed just 6.70 yes contracts available at 94¢. Buying 10 against that snapshot would average 94.33¢, while buying 100 would average 94.933¢. The marginal level for both sizes was 95¢. January above 4.75% showed 21 contracts at 1¢. Buying 100 would average 1.79¢ and there was no visible bid to sell into. January above 4.00% had no visible offer. This is why an indicative midpoint or reported volume cannot establish trade capacity.

The collector uses one [public market listing](https://external-api.kalshi.com/trade-api/v2/markets?series_ticker=KXFED&status=open&limit=1000). It keeps the two nearest active KXFED meetings and a fixed band of thresholds from 4.00% through 5.00%. It reads up to ten displayed levels per side per [public order book](https://docs.kalshi.com/api-reference/market/get-market-orderbook) in sequence. Each receipt includes a local UTC time, HTTP date and checksum. No exchange quote event time was supplied. Coverage is limited to this band and the thresholds overlap.

For each no bid at price *p* cents, the equivalent yes offer is 100 − *p* cents with the same quantity. Starting at the cheapest offer, walk displayed sizes until the requested 10 or 100 contracts are reached. Report filled quantity, average price weighted by quantity, worst level reached and average price minus best offer. An incomplete book returns the visible quantity with null full-order prices. A dash means unavailable. Estimates exclude fees, latency, cancellations, replenishment, queue effects and any exit cost. They cannot be treated as executions or fair values.

## Reproduction

Run `python depth.py NEW_FOLDER` for a fresh pair of captures. The program waits 61 seconds after the first batch before making the second and exits after two batches. It uses public unauthenticated GETs only. Run `python depth.py EXISTING_FOLDER --replay` against the private raw captures to verify hashes and exact output offline. Run `python check_depth.py` for five isolated checks. Do not publish raw order books without confirming redistribution terms.
