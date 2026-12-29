# Sigil Markets / Exposure

Paper archive v1. Open /markets?view=exposure. Three independent clocks. The December 28 New York capture uses UTC dates in the UI. No broker, model weights, live positioning, automatic jobs or production data writes. No Andra data or code used.

## Rebuild

From research/hazards, Node 22+, npm ci. Use fresh directories outside the repo for raw and output. Review candidate data before replacing the four corresponding JSON files in web/src/components/Markets. Published fixture tests intentionally pin this archive.

- node build.mjs /tmp/new-raw /tmp/output/hazards.json --fetch (creates new raw folder). Without --fetch, give an existing folder containing plants.csv, quake.json and nasa.json. Source URLs and SHA256 values are in hazards.json. Local receipt time does not prove first publication.
- node maps.mjs /tmp/empty-folder /tmp/output --fetch (both folders already exist). Without --fetch, place source files named per the URL keys in maps.mjs in the first folder. Snapshot selection excludes aircraft without recent positions, outside the type list or at ground level. It is a sample, not a census. Aircraft identifiers are discarded. The nearest airport cannot establish a flight path. No interpolation.
- node reactions.mjs early.csv prices.csv > /tmp/output/reactions.json. CSV fields date,nhpc_close,nifty_close,nhpc_yahoo_check,nifty_yahoo_check. Dates ISO in India. Prices must be positive. Check fields are match, missing or mismatch. One row per shared trading date, ascending. Never mix calendar dates with session counts.
- HAZARD_INPUT=/path/to/pilot node --test *.test.mjs for full fixture tests. Omitting the variable skips raw hazard replay.

## Interpretation

Question: does NHPC lag the Nifty 50 following forced disruptions? Three selected episodes all lagged next paired close, only two lagged after five. Too few observations to establish an effect. Four other maintenance or repair comparisons, not independent controls. Source citations in reactions.json, links.ts and Atlas.tsx. Dates from the Indian Central Electricity Authority and an NHPC regulatory filing. Unit records for a common shock are grouped. Company operator evidence does not prove economic ownership throughout every historical window. No outage verified from December's earthquakes. Secondary issuer candidates do not enter the study.

Measured NHPC raw closing price return minus Nifty 50 price index return in percentage points. Last paired close on or before event day to N paired closes later. This can miss intraday moves. 2012-09-08 special session lacked paired coverage. Dates of first public knowledge unavailable. Overlaps, dividends, broad regional shocks and selection are confounders. No execution assumptions, costs, positions, realized returns or causal interpretation. Longer unpublished windows are null.

Upstox /v2/historical-candle/{key}/day/{end}/{start} at api.upstox.com, NSE_EQ|INE848E01016 and NSE_INDEX|Nifty 50, 2012–16, 2017–22 and 2023-01-01 through 2026-12-28 inclusive. Cross-check Yahoo Finance chart closes NHPC.NS and ^NSEI within 0.01 on endpoints. Missing comparisons flagged. Raw price files excluded. The fixed archive is descriptive only. Additional releases require fresh rights and point-in-time review.

## Attribution

- World Resources Institute and partners, Global Power Plant Database, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ filtered and matched by distance. Historical records, not evidence of current operations.
- USGS weekly earthquake feed and NASA EONET open events. Nearest surface points, no intensity or storm footprint. NASA FIRMS MODIS C6.1 NRT detections binned by two degrees, counts include repeat observations. The observed file spans two dates. These are not distinct fires.
- Natural Earth public domain 110m land rounded to 0.1 degree. OurAirports public domain coordinates. The derived aviation.json database is offered under ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/ with attribution to https://adsb.lol/. Data transformations are provided in maps.mjs. Keep the data license and attribution with exports.
