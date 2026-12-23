# Cotton forecast layer — retained sources

USDA FAS Cotton: World Markets and Trade, November 2026 and December 2026. Both PDFs forecast the same 2026/27 marketing year (August 2026–July 2027). Production and export quantities are in thousands of 480-lb bales. They are forecasts, not realized outputs or trading signals. Report dates are retained at month precision; actual first-public and historical first-received timestamps are unknown. Receipt clocks are today's downloads, never historical availability certification.

The reports were retrieved directly from USDA. See retrieval.json for the source URLs and receipt times. The December URL can change when USDA publishes a new edition. Use the retained files and verify their hashes in manifest.json to reproduce this comparison.

Selection: eight countries with nonzero production or export revision in the December summary for MY 2026/27: Australia, Brazil, Cameroon, Cote d'Ivoire, India, Mali, Turkey, United States. All eight have both forecast levels in Table 05 in both PDFs. World is a ninth, separately displayed reported aggregate. Printed zero revision is distinct from outside this selected sample. Other countries are not assumed to have zero output or zero revisions.

Derived columns: December minus November. Selected country production changes sum to -1580 and export changes to +625, matching reported world differences. This reconciliation does not make the eight countries a complete world-production dataset.

The Table 05 extraction uses PyMuPDF 1.26.7 sorted text. Source rows are retained verbatim in data.json and checked against each extracted PDF text. The table has eight numeric columns: area, production, imports, total supply, domestic use, loss, exports, ending stocks. Production is numeric index 1 and exports index 6. Missing or duplicate selected rows stop the build. Do not use the metric-ton tables.

Geometry: Natural Earth v5.1.1 ne_110m_admin_0_countries.geojson, pinned tagged upstream URL and SHA256 in retrieval.json. Made with Natural Earth. Public domain: https://www.naturalearthdata.com/about/terms-of-use/ . Each selected source ISO3 joins exactly one country feature; the world aggregate has no polygon. Simplified equirectangular display omits Antarctica; polygon area does not encode crop acreage. Boundaries are context, not a sovereignty claim.

Offline regeneration from Sigil root: run web/src/components/CottonForecast/extract.py with --reader pointing to a private PyMuPDF 1.26.7 directory; then node web/src/components/CottonForecast/build.mjs. This reads retained PDFs and GeoJSON; no download is required. Node build writes data exports, compact component JSON and manifest. The one-time retrieve.mjs refuses to overwrite an existing receipt. A later monthly vintage needs a separate reviewed directory and selection audit.
