# EQT daily archive · April 21–23, 2025

Sigil adapted [post-no-preference/options](https://www.dolthub.com/repositories/post-no-preference/options)
and [post-no-preference/stocks](https://www.dolthub.com/repositories/post-no-preference/stocks)
on DoltHub. The original selection and arrangement and this adaptation in
`eqt.json` carry the [CC BY-SA 4.0 license](https://creativecommons.org/licenses/by-sa/4.0/).
Keep attribution, source links, this license and a description of changes when
sharing the adaptation. No endorsement or warranty is implied.

The snapshots were retrieved on December 24, 2026. Prices and strikes are USD
per share. Sigil retained only EQT, converted decimal strings to numbers, renamed
`expiration` to `expiry`, split calls and puts into arrays and dropped the symbol,
Greeks, volatility and unused stock fields. Stock closes are as published, with
no adjustments applied by Sigil. Rows follow date, expiration and numeric strike.

| Date | Stock close | Calls | Puts | Expirations observed |
| --- | ---: | ---: | ---: | --- |
| April 21 | $47.68 | 48 | 48 | May 2, May 16, June 20 |
| April 22 | $48.57 | 49 | 49 | May 9, May 23, June 20 |
| April 23 | $48.75 | 51 | 51 | May 9, May 23, June 20 |

Only 10 of 94 expiry and strike pairs appear on all three days for each side.
Missing entries remain unobserved. The extract contains no receipt or observation
times, displayed sizes or synchronized stock quotes. A date cannot establish
whether a quote preceded a release. Use for historical comparison only. Keep
these rows out of simulated fills and model scoring.

## Source pins

| Local response | Table and revision | SHA-256 of original response bytes |
| --- | --- | --- |
| `EQT-quotes.json` | `option_chain` at `ms4rsgc5tc82ee8cvhl7odipkam78n0n` | `9cdde00412d8d1335a13d976974c6bd58e8aa5872c21ee587a770ac4a420f841` |
| `EQT-puts.json` | `option_chain` at `ms4rsgc5tc82ee8cvhl7odipkam78n0n` | `6736589fa9f81fdcc9f26ba8f733c7152e1f0f3a373f5cb805d81632ed8e4d19` |
| `stock-prices.json` | `ohlcv` at `6stha3m82670t8k9rgu5uovt06vc36gc` | `50c9c60702666d0d689ba9bca05ef3792357b0f85f3bde00669effecbd668d6b` |

The original option selections used the following query once per side, substituting
`Put` for `Call` in the second selection.

```sql
SELECT date,act_symbol,expiration,strike,call_put,bid,ask,vol,delta
FROM option_chain AS OF 'ms4rsgc5tc82ee8cvhl7odipkam78n0n'
WHERE date IN ('2025-04-21','2025-04-22','2025-04-23')
AND act_symbol='EQT' AND call_put='Call' AND expiration <= '2025-06-20'
ORDER BY date,expiration,strike LIMIT 200
```

The original stock file includes four issuers. Only EQT is retained here.

```sql
SELECT date,act_symbol,open,high,low,close,volume FROM ohlcv AS OF '6stha3m82670t8k9rgu5uovt06vc36gc'
WHERE (date IN ('2025-04-21','2025-04-22','2025-04-23') AND act_symbol='EQT')
OR (date IN ('2025-04-29','2025-04-30','2025-05-01') AND act_symbol='CRK')
OR (date IN ('2025-04-30','2025-05-01','2025-05-02') AND act_symbol='SM')
OR (date IN ('2025-05-05','2025-05-06','2025-05-07') AND act_symbol='CRC')
ORDER BY act_symbol,date LIMIT 20
```

## Offline reproduction

After comparing the three original file hashes above, run the following Node
snippet from their directory. It reproduces the data digest without writing
files. The initial extraction also matched all 299 EQT records in the local
Catalyst archives (`closes.json`, `calls.json`, `puts.json`) field by field.

```js
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const rows = name => JSON.parse(readFileSync(name, "utf8")).data.rows.filter(r => r[1] === "EQT");
const closes = rows("stock-prices.json").map(([date,,,,,close]) => ({ date, close: +close }));
const chain = (name, side) => rows(name).map(([date,,expiry,strike,kind,bid,ask]) => {
  if (kind !== side) throw Error("Unexpected contract side");
  return { date, expiry, strike: +strike, bid: +bid, ask: +ask };
});
const archive = { closes, calls: chain("EQT-quotes.json", "Call"), puts: chain("EQT-puts.json", "Put") };
console.log(createHash("sha256").update(JSON.stringify(archive)).digest("hex"));
```

The normalized SHA-256 is `30cf739f10906aaaec3104c9d7b3bb301395ed954fbc9bc356d60ef513541571`.
From the repository root, `node --test web/tests/quant-eqt.test.mjs` checks it
independently of indentation and line endings, plus dates, counts, ordering,
contract gaps and sample spreads.
