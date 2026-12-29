# World maritime layers

Keep the NOAA weather observations separate from the historical AIS sample. Both use one-degree cell centroids. Neither counts all ships or establishes port calls, route, cargo, issuer or commercial activity. Raw identifiers are omitted.

## NOAA NDBC

Data source [NOAA/NWS National Data Buoy Center](https://www.ndbc.noaa.gov/data/realtime2/ship_obs.txt). [NWS disclaimer](https://www.weather.gov/disclaimer/). Derived counts of anonymous SHIP weather observations, retaining the three latest hourly bins. A vessel may report repeatedly. Named fixed station rows are excluded. Timestamps are nominal report hours, not feed receipt times. Most recent hour can be incomplete. Node 22 command `node worldships.mjs /tmp/new-raw /tmp/new-output.json --fetch` takes a new snapshot. Without the final flag it reads existing raw text. Respect provider cache of ten minutes, reject stale refreshes and keep prior data marked as archived on failures.

## Volunteer AIS archive

Contains information from the [Open Waters AIS volunteer database](https://openwaters.io/ais/#license), available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). This derivative volunteer.json is offered under the same license. Keep the credit, source, license and machine-readable JSON download with the map and exports. Filtered to volunteer receiver source kinds, excluding other upstream feeds. Position times approximate based on HTTP response date minus position age. Keep one latest observation per vessel identifier across 16 zoom-2 vector tiles within 30 minutes of archive cutoff. The upstream map thins crowded areas, and receivers have incomplete coverage. No tracks or individual identifiers included.

This is a static, manually requested non-commercial archive. No scheduled API access. [Access limits](https://openwaters.io/api/ais/#limits) and [data licenses](https://openwaters.io/ais/faq/license/) apply. Before further collection assess eligibility, particularly for commercial use. For permitted one-off reproduction, copy volunteer.mjs to an isolated folder, install @mapbox/vector-tile@3 and pbf@5, then run `node volunteer.mjs /tmp/new-output.json`. Raw multi-source tiles should not be distributed. Source mix and sampling change over time.

## Interactive map

Local AIS is an opt-in personal, noncommercial browser view. Selecting a preset or scanning the center sends the requested bounding box to Open Waters. While visible the view checks every two minutes for reports no older than 30 minutes. Only an outlined four-degree area is queried. No ship history is stored. See the [provider access policy](https://openwaters.io/terms/user-agent/) and upstream attribution in the UI. Archive mode stops those requests.

The 1:50m coastline, borders, lakes and populated places use public domain [Natural Earth](https://www.naturalearthdata.com/) data. To regenerate the geometry, put the four ne_50m GeoJSON sources in a directory as land.json, lakes.json, admin_0_boundary_lines_land.json and populated_places_simple.json. Add [IMF PortWatch ports](https://hub.arcgis.com/api/v3/datasets/acc668d199d1472abaaf2467133d4ca4_0/downloads/data?format=csv&spatialRefId=4326&where=1%3D1) as ports.csv. Run node geography.mjs INPUT_DIR OUTPUT_DIR with papaparse installed. Paths use signed deltas in thousandths of a degree. Port calls are historical averages, and leading industry is a proxy.

Run lanes.cjs from an isolated directory with searoute-js@0.1.0 to generate lanes.json. The six example routes use the Eurostat sea network with manually assigned chokepoints. Paths are generalized and can appear inland at high zoom. They are unsuitable for navigation. Company links describe dated exposures only. See disruptions.md for the separate proxy baskets and methodology.
