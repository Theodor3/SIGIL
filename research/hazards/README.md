# Sigil Markets / Exposure

Paper archive v1 and v2. Open /markets?view=exposure. Three independent clocks. The December 28 New York capture uses UTC dates in the UI. No broker, model weights or production database writes. See v2 for network refresh. No Andra data or code used.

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

## v2 · network refresh and expanded samples

The authenticated /api/atlas/{connections,jets,heat} handlers share a bounded per-process cache. One startup warmup, followed by requests only while viewed. Hidden tabs suspend polling. Timers are 10 minutes for geographic matches, 90 seconds for eight ADSB.lol regions and 30 minutes for NASA FIRMS. The data providers have independent observation delays. Heat counts are per 2° cell. Positions and distance to the nearest sampled medium/large airport do not establish ownership or destination. api/routes/atlas_airports.json is a public-domain OurAirports extract within 6 degrees latitude and 8 degrees longitude of regional query centers. ADSB.lol derivative remains under ODbL 1.0. Failures retain prior observations and mark stale or show the static archive. Health discloses feed timestamps and coverage only. Unreviewed WRI versions are rejected.

The event study is fixed at Dec 28, 2026. NUCLEAR.md documents the 433 US issuer baselines, price and ownership sources. EIA plant codes match the numeric WRI USA id suffix. James A Fitzpatrick uses WRI coordinates for display because EIA status coordinates differed. Historical ownership is uncertain. For India, the case rows in india.mjs were transcribed from the linked CEA FY24–25 and FY25–26 Annex 5.1 reports. These are selected NHPC forced outages ≥24 hours, not an exhaustive failure census. Site records follow WRI with a GEM reference for Parbati II. The map groups 34 event dates to 33 distinct market baselines, including one shared Friday close. Day one lagged Nifty 50 on 17 of 33, mean −0.038 pp. Grouped price-only observations overlap and can include ex-dividends. First-public times are not known. The older Chamera comparison sample overlaps and must not be added. No trading inference.

Run node india.mjs /private/prices.csv with the private Upstox inputs described above. Header date,nhpc_open,nhpc_close,nhpc_yahoo_check,nifty_open,nifty_close,nifty_yahoo_check in that order. Set NHPC_CSV for exact tests. For full tests set HAZARD_INPUT, NHPC_CSV, NUC_STATUS and NUC_PRICES then run node --test research/hazards/*.test.mjs from repo root.

### Transport and satellite views

Ships displays filtered Baltic AIS, not a worldwide traffic census. Fintraffic / digitraffic.fi (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/), selected commercial codes 60, 70 and 80 with reports no older than 15 minutes relative to the source update, rounded and de-identified. GET positions and type metadata every two minutes while viewed. Rebuild via node ships.mjs EMPTY_DIR NEW_OUTPUT --fetch. No inference of ownership, passenger count, destination or cargo.

Chokepoints refreshes every six hours from IMF PortWatch's two ArcGIS CSV downloads. Counts use the latest complete two weeks (ending on the latest date in the source, with incomplete panels rejected). Regenerate with node flows.mjs EMPTY_DIR NEW_OUTPUT YYYY-MM-DD --fetch. This is a delayed aggregate. Attribution and source hashes are included in flows.json. See https://portwatch.imf.org/ and https://www.imf.org/external/terms.htm before reuse.

Night lights fetches NASA GIBS NOAA-20 VIIRS gap-filled BRDF corrected daily radiance tiles (EPSG:4326, 500m tile matrix, 288 degrees / 2^zoom) from the browser. Request two UTC dates back and optionally 30 days earlier. Validate layer-time-actual on every tile. Missing or mismatched imagery falls back to a dated, stitched overview of Dec 26, 2026 (level 1, columns 0–2, rows 0–1, cropped to 1280×640 and converted to JPEG). Visualization only. No pixels are used as outage labels. Source https://viirsland.gsfc.nasa.gov/Products/NASA/BlackMarble.html. NASA GIBS imagery, Natural Earth coastlines. Source timestamps are independent across all map layers.
