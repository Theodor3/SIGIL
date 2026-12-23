# State exposure for the corn planting map

Supply a private site inventory to count sites across the same 18 US states as Sigil's USDA planting map. Each site carries equal weight. A state with 30% of the matched sites need not account for 30% of capacity, acreage, sales or risk.

## Run locally

Use Python 3.11+ from the checkout root. The local SigilLab source cache holds the pinned MapLibre and deck.gl ZIPs used by `research.atlas.build`. Keep those archives intact. The DuckDB Spatial and Tippecanoe ZIPs are source distributions. This integration does not bundle their binaries.

For an environment with a previously installed DuckDB 1.4.4 plus its matching Spatial extension, run the following in PowerShell. Use a new private output directory on each invocation.

```powershell
python -B research/spatial_layers/build.py `
  --sites "$HOME/private/sites.csv" `
  --as-of 2026-12-22T00:00:00Z `
  --sources "C:/workspace/SigilLab/2026-12-15/sources" `
  --out "$HOME/private/sigil-corn-20261222"
```

To load a signed extension directly from disk, append this option to the command above. The private path below is reserved for the uncompressed DuckDB 1.4.4 `windows_amd64` Spatial binary.

```powershell
--spatial-extension "C:\workspace\SigilLab\2026-12-22\Agent-Tools\spatial\spatial.duckdb_extension"
```

The file must already exist and match the DuckDB release and platform. DuckDB verifies the signature during loading. Omitting the option uses the installed extension cache. Neither path downloads an extension or silently switches engines if loading fails.

Without Spatial, omit `--spatial-extension` and append `--engine python` for an offline point-in-polygon implementation using the Python standard library and the two pinned geography archives. Pillow is only needed when rendering the separate raster atlas. Both engines use the same simplified display boundaries. Their results can differ very close to a line or where Spatial repairs invalid geometry. Use survey-quality boundaries for precise operational decisions.

### Dependency setup

For a new environment, these separate provisioning commands require network access unless the corresponding packages and extension are already cached. They are never invoked by the layer builder.

```powershell
python -m pip install -r research/spatial_layers/requirements.txt
python -c "import duckdb; duckdb.connect().execute('INSTALL spatial')"
```

Use the same Python executable and OS account to provision and run. The default engine loads the installed extension with automatic downloads disabled and disables external access before creating the point table. It stops if Spatial cannot load. The SQL in `assign.sql` uses `ST_Intersects` for candidates and `ST_Contains` to require a unique interior match. The cached [DuckDB Spatial source](https://github.com/duckdb/duckdb-spatial/tree/6a4dac1c154d71e0e6f02f3ac687baf87e808e79) is a reference. The installed extension must match the actual DuckDB version and platform.

## Site file

Use UTF-8 CSV with this exact header and at least one data row.

```csv
site_id,longitude,latitude,observed_at,available_at
```

Supply one nonblank unique ID per site. Coordinates are finite WGS84 decimal degrees, longitude first (−180 to 180), then latitude (−90 to 90). Both timestamps and the cutoff require an ISO 8601 UTC offset or `Z`. Each row must satisfy `observed_at <= available_at <= as_of`. Invalid rows, duplicate IDs and future data reject the entire input. Select a snapshot before running if the source contains multiple versions of a site.

The cutoff dates the supplied inventory only. The crop observation and report date remain those of the pinned historical USDA report, even if the site inventory is more recent. Treat this as a retrospective overlay. It does not reconstruct what a trader knew at the crop report date.

## Output

Select `state-exposure.json` in PlantingMap. The schema version is 1 and the kind is `sigil.corn.state-exposure`. Each row has a two-letter state `code`, state name `state`, the existing report's planting `gap` in percentage points, site `count`, and `share` as a fraction of matched sites. All 18 states are present. With no matches every share is zero.

The input total equals the sum of three categories.

- `matchedCount` includes points inside exactly one reporting state.
- `ambiguousCount` includes boundary-only matches and points intersecting multiple states.
- `outsideCount` includes points outside all 18 reporting states, including elsewhere in the US.

The output folder also holds `state-exposure.csv` with the same rows, `state-exposure.geojson` with their state outlines, `licenses.txt` with attribution, and `source.json` with the engine, source revisions and file digests. Site IDs and individual coordinates stay out of the exports. Small counts can still reveal commercially sensitive information. Keep these files private.

## Optional vector PMTiles

To generate the public corn planting layer alone, use `--report-only`. It reads the pinned report and map source archives, without a facility CSV, cut-off time or DuckDB extension. The following command uses the local Docker image described below. Replace the last option with any supported tiler, or leave it off for GeoJSON only.

```powershell
python -B research/spatial_layers/build.py --report-only --sources "C:/workspace/SigilLab/2026-12-15/sources" --out "$HOME/private/planting-20240512" --tippecanoe-image sigil-tippecanoe:2.82.0
```

The public layer is `sigil_corn_planting` in `corn-planting.pmtiles`, with `corn-planting.geojson`, source details and licenses alongside it. Select features by the two-letter `code`. Each feature contains the underlying state report fields, including the current percentage of acreage planted and the gap in percentage points.

Choose one of these options for `build.py` to generate `state-exposure.pmtiles`. Omitting all three keeps the normal JSON, CSV and GeoJSON workflow. A failed tiling step leaves those aggregate files available.

| Execution environment | Option to append |
| --- | --- |
| Existing native executable | `--tippecanoe "/absolute/path/to/tippecanoe"` or a trusted Windows `.exe` |
| Windows with an existing Linux distribution | `--tippecanoe-wsl /home/USER/.local/opt/sigil-tippecanoe-2.82.0/tippecanoe --wsl-distro Ubuntu` |
| Local Linux container with the image installed | `--tippecanoe-image sigil-tippecanoe:2.82.0` |

Use the actual Linux username and distribution. Omit `--wsl-distro` to use the default. WSL must be able to access the Windows output drive. The Windows host never interpolates a shell command or provisions WSL. Both native and WSL modes require a trusted executable with PMTiles support. A Linux wheel or source ZIP cannot serve as a Windows executable.

The tiler reads a temporary copy of the state polygons and aggregate counts. It writes the `sigil_corn_sites` vector layer at zooms 2 through 6. Treat small counts as sensitive. The Docker option uses the local default context, mounts only the temporary folder, disables container networking and never pulls an image during export. Local directories mounted through Docker must be shared with its engine.

### Install from the pinned source

The installer uses the [Felt Tippecanoe v2.82.0 archive](https://github.com/felt/tippecanoe/tree/a888304b19cf1ed144341a8218a9421f47248d4e) named `tippecanoe-a888304b19.zip` alongside the atlas source archives. It requires Python 3.11+ and compares the archive digest against the pin before extraction. It builds the CLI target only.

On Linux or in an existing WSL distribution with `gcc`, a C++17-capable `g++`, `make`, `libsqlite3-dev` and `zlib1g-dev`, run from the Sigil root in the Linux shell. Supply the local ZIP directory as seen by Linux. The executable goes in a new user-owned folder under `~/.local/opt`. Supply `--prefix` for a different new directory.

```sh
python3 -B research/spatial_layers/install_tippecanoe.py --sources /mnt/c/workspace/SigilLab/2026-12-15/sources
```

On Windows with Docker Desktop already running Linux containers, use the following PowerShell command from the Sigil root. The image build needs Debian package access and the Debian base image unless those build layers are cached. The build context contains the upstream source and recipe, with no Sigil inputs.

```powershell
python -B research/spatial_layers/install_tippecanoe.py --sources "C:/workspace/SigilLab/2026-12-15/sources" --docker
```

The browser's JSON overlay and the separate raster atlas remain usable without a vector tiler.

### Windows build with private MSYS2

Use a fully extracted **MSYS2 POSIX** x86-64 toolchain with `usr/bin/g++.exe`, GCC's internal compiler programs, binutils, runtime and C/C++ development files, and the MSYS SQLite and zlib headers, libraries and DLLs. MinGW-only toolchains omit the POSIX process and memory mapping APIs that this source uses. Run with Windows Python 3.11+ from the Sigil root.

```powershell
$tools = 'C:/workspace/SigilLab/2026-12-22/Agent-Tools'
$py = Join-Path $tools 'python/Scripts/python.exe'
& $py -B research/spatial_layers/build_msys.py `
  --msys "$tools/msys64" `
  --sources 'C:/workspace/SigilLab/2026-12-15/sources' `
  --out "$tools/tippecanoe-msys" --jobs 2
```

Use the actual toolchain directory and a new installation folder. The script works offline. It extracts the pinned ZIP into a temporary directory, reads the CLI object list from the Makefile, compiles individual translation units with GNU C++17 and `-O2`, and links the executable directly. Make and a POSIX shell are unnecessary. GNU mode exposes the POSIX declarations. The extracted copy uses `fstatvfs` and fragment size for free space and omits advisory memory hints when the MSYS headers lack the corresponding constants. No edits are made to the archive, the installed toolchain or the machine PATH.

Keep the whole output directory together. The executable uses its adjacent MSYS runtime DLLs and private POSIX temporary directory. Supply `--tippecanoe "$tools/tippecanoe-msys/usr/bin/tippecanoe.exe"` to either export mode. The resulting executable requires those DLLs on Windows.
