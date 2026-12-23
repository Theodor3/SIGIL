# Corn planting map

This layer belongs to study `CROP-SPATIAL-ALIGNMENT-001`. On May 12, 2024, Illinois trailed the printed 2019–23 planting average by 14 percentage points. Ohio was 12 points ahead. The report contains 18 states. Other states are unobserved, never zero. Minnesota's zero gap has its own color.

The React component in `web/src/components/PlantingMap` joins the existing `cornPlanting.rows` by name to projected SVG paths. It works without an HTTP request, tile server or GPU. The same source polygons and report also generate a transparent PMTiles v3 raster layer for GIS tools. The page renders the SVG directly, so loading the large archive is unnecessary. The browser uses a spherical Albers projection and the raster tiles use Web Mercator.

## Rebuild offline

Use Python 3.11+ with Pillow and the three original pinned GitHub ZIPs in a local source folder. Run from the Sigil root. Replace the example output path with an unused staging directory. The script rejects changed archives or a different USDA snapshot. It imports the PMTiles Python library directly from its verified ZIP.

```powershell
python -B research/atlas/build.py --sources C:/workspace/SigilLab/2026-12-15/sources --report web/public/research/corn-planting/data.json --out C:/workspace/planting-atlas-review
$env:SIGIL_ATLAS_OUTPUT = 'C:/workspace/planting-atlas-review'
node --test research/atlas/atlas.test.mjs
```

The builder writes four files. `planting.pmtiles` holds 54 transparent PNG tiles at zooms 2–6. The upstream reader checks every tile, reads the metadata back and checks all 18 interior colors at zoom 6. `receipt.json` records source IDs, digests, dates, gaps and bin colors. `paths.json` and `licenses.txt` belong beside the component after review. The Node checks compare the archive header and metadata with the application’s checked-in SVG data and both existing USDA data exports. Without the environment variable, only the geometry and USDA checks run.

## Inputs and limits

- [USDA NASS Crop Progress, May 13, 2024](https://esmis.nal.usda.gov/sites/default/release-files/8336h188j/0v839q40t/xs55p3233/prog1924.txt), the edition retained by Sigil. Its historical first availability is unknown.
- [Protomaps PMTiles](https://github.com/protomaps/PMTiles/tree/2a924423ca7db9a17157e5b17cb50437ac2c5f62/python/pmtiles) Python 3.8.2 library, reader and writer. Archive name `PMTiles-2a924423ca.zip`.
- [MapLibre GL JS sample polygons](https://github.com/maplibre/maplibre-gl-js/blob/ea43bac65df09c44fc3c7ba30ce0e86f630b9f3b/docs/assets/us_states.geojson), reprojected for the state shapes. Archive name `maplibre-gl-js-ea43bac65d.zip`.
- [deck.gl state fixture](https://github.com/visgl/deck.gl/blob/f18aa5712d95bfce2777ae2495d272ecafb6a4fc/test/data/us-states.geo.json) supplies state abbreviations and verifies the state codes. Archive name `deck.gl-f18aa5712d.zip`.

The MapLibre and deck.gl inputs are data assets. Their JavaScript runtimes are not needed here. Keep `licenses.txt` with exported layers. Example outlines include some Great Lakes waters. State fills describe statewide figures and are unsuitable for locating corn fields, estimating acres by polygon area or evaluating trading performance.
