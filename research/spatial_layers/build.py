"""Export the USDA state map, optionally with private facility counts."""
from __future__ import annotations

import argparse
from collections import Counter
import csv
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT))
from research.atlas.build import states, REPORT, PINS  # shares geometry with the map

DATA = ROOT / "web/public/research/corn-planting/data.json"
ATTRIBUTION = "USDA NASS, MapLibre example boundaries, deck.gl state codes"
HEADERS = ["site_id", "longitude", "latitude", "observed_at", "available_at"]


def utc(value):
    parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    if parsed.utcoffset() is None:
        raise ValueError("Timestamps require a UTC offset")
    return parsed.astimezone(timezone.utc)


def read_sites(path, cutoff):
    # Only a transient integer index, longitude and latitude reach the spatial engine.
    seen = set()
    coords = []
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        if rows.fieldnames != HEADERS:
            raise ValueError("Expected CSV columns " + ",".join(HEADERS))
        for line, r in enumerate(rows, 2):
            if None in r or None in r.values():
                raise ValueError(f"Row {line} must contain exactly five fields")
            key = r["site_id"].strip()
            if not key or key in seen:
                raise ValueError(f"Blank or duplicate site identifier at row {line}")
            seen.add(key)
            try:
                lon, lat = float(r["longitude"]), float(r["latitude"])
                observed, available = utc(r["observed_at"]), utc(r["available_at"])
            except (ValueError, OverflowError):
                raise ValueError(f"Malformed coordinates or timestamp at row {line}") from None
            if not (-180 <= lon <= 180 and -90 <= lat <= 90) or not all(map(math.isfinite, (lon, lat))):
                raise ValueError(f"Expected WGS84 longitude, latitude at row {line}")
            if not observed <= available <= cutoff:
                raise ValueError(f"Expected observation <= availability <= cutoff at row {line}")
            coords.append((len(coords), lon, lat))
    if not coords:
        raise ValueError("Provide at least one site")
    return coords


def polygons(rows, shapes):
    # The shared atlas loader accepts only closed rings without holes.
    return {shapes[state][0]: {"type":"MultiPolygon",
                               "coordinates":[[ring] for ring in shapes[state][1]]}
            for state in rows}


def spatial(points, shapes, extension: Path | None = None):
    import duckdb
    load = "LOAD spatial"
    if extension is not None:
        path = extension.resolve(strict=True)
        if not path.is_file() or path.suffix.lower() != ".duckdb_extension":
            raise ValueError("Supply a signed Spatial .duckdb_extension file")
        # LOAD requires a literal. Quote apostrophes in the absolute local path.
        load = "LOAD '" + path.as_posix().replace("'", "''") + "'"
    with duckdb.connect(":memory:", config={"autoload_known_extensions":False,
                                            "autoinstall_known_extensions":False,
                                            "allow_unsigned_extensions":False}) as db:
        try:
            db.execute(load)
        except duckdb.Error as exc:
            raise RuntimeError(f"Cannot load signed Spatial for DuckDB {duckdb.__version__}. "
                               "Use a matching local --spatial-extension, install Spatial "
                               "separately or explicitly choose --engine python.") from exc
        db.execute("SET enable_external_access = false")
        db.execute("SET threads = 2")
        db.execute("CREATE TABLE states (code VARCHAR, shape VARCHAR)")
        db.executemany("INSERT INTO states VALUES (?, ?)",
                       [(code, json.dumps(geom)) for code,geom in shapes.items()])
        db.execute("CREATE TABLE sites (id BIGINT, lon DOUBLE, lat DOUBLE)")
        # Avoid a separate SQL statement per site.
        for start in range(0, len(points), 10000):
            batch = points[start:start+10000]
            db.execute("INSERT INTO sites SELECT unnest(?::BIGINT[]), unnest(?::DOUBLE[]), "
                       "unnest(?::DOUBLE[])", [list(col) for col in zip(*batch)])
        counts = Counter(dict(db.execute((HERE / "assign.sql").read_text(encoding="utf8")).fetchall()))
        return counts, "duckdb-spatial " + duckdb.__version__


def ring_hit(x, y, ring):
    # Planar ray crossing against the same small-scale outlines as the map.
    inside = False
    for (x1,y1),(x2,y2) in zip(ring, ring[1:]):
        if min(y1,y2) <= y <= max(y1,y2) and min(x1,x2) <= x <= max(x1,x2):
            if abs((x-x1)*(y2-y1) - (y-y1)*(x2-x1)) <= 1e-12:
                return 2
        if (y1>y) != (y2>y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1:
            inside = not inside
    return int(inside)


def python_overlay(points, shapes):
    rings = []
    for code,geom in shapes.items():
        for (ring,) in geom["coordinates"]:
            xs,ys = zip(*ring)
            rings.append((code, ring, min(xs), max(xs), min(ys), max(ys)))
    counts = Counter()
    for _,x,y in points:
        hits = set()
        boundary = False
        for code,ring,left,right,bottom,top in rings:
            if left <= x <= right and bottom <= y <= top:
                result = ring_hit(x,y,ring)
                if result:
                    hits.add(code)
                    boundary |= result == 2
        if boundary or len(hits)>1:
            counts["ambiguous"] += 1
        elif hits:
            counts[hits.pop()] += 1
        else:
            counts["outside"] += 1
    return counts, "python-ray-crossing-v1"


def write(path, obj):
    with path.open("x", encoding="utf8") as out:
        json.dump(obj, out, allow_nan=False, ensure_ascii=False, separators=(",",":"))
        out.write("\n")


def tippecanoe_command(args, stage: Path):
    if args.tippecanoe is not None:
        binary = args.tippecanoe.resolve(strict=True)
        if not binary.is_file() or not os.access(binary, os.X_OK):
            raise ValueError("Supply an executable Tippecanoe binary")
        if os.name == "nt" and binary.suffix.lower() != ".exe":
            raise ValueError("On Windows, supply a trusted .exe or use --tippecanoe-wsl")
        return [str(binary)]
    if args.tippecanoe_wsl is not None:
        wsl = Path(os.environ["SystemRoot"]) / "System32" / "wsl.exe"
        cmd = [str(wsl)]
        if args.wsl_distro:
            cmd.extend(["--distribution", args.wsl_distro])
        # No user shell or path interpolation. WSL translates the Windows working directory.
        return cmd + ["--exec", args.tippecanoe_wsl]
    if "," in str(stage):
        raise ValueError("Docker's --mount syntax needs an output folder without commas")
    cmd = ["docker", "--context", "default", "run", "--rm", "--pull=never",
           "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
           "--tmpfs=/tmp:rw,nosuid,nodev,size=256m", "--mount", f"type=bind,src={stage},dst=/tiles",
           "--workdir", "/tiles", "--entrypoint", "tippecanoe"]
    if os.name == "posix":
        cmd.extend(["--user", f"{os.getuid()}:{os.getgid()}"])
    return cmd + [args.tippecanoe_image]


def vector_tiles(args, geo: Path):
    # Keep the private site file and all other outputs outside the tiler's working directory.
    destination = geo.with_suffix(".pmtiles")
    layer = "sigil_corn_planting" if args.report_only else "sigil_corn_sites"
    title = "USDA corn planting by state" if args.report_only else "Sigil corn planting and facility counts"
    with tempfile.TemporaryDirectory(dir=geo.parent, prefix="sigil-tiles-") as tmp:
        stage = Path(tmp)
        shutil.copyfile(geo, stage / geo.name)
        cmd = tippecanoe_command(args, stage)
        subprocess.run([*cmd, "-Z", "2", "-z", "6", "-l", layer,
                        "-n", title, "-A", ATTRIBUTION,
                        "-o", destination.name, geo.name],
                       check=True, cwd=stage, stdin=subprocess.DEVNULL)
        result = stage / destination.name
        if result.is_symlink() or not result.is_file() or not result.stat().st_size:
            raise RuntimeError("Tippecanoe did not create a regular PMTiles file")
        with result.open("rb") as src, destination.open("xb") as dst:
            shutil.copyfileobj(src, dst)
    print(destination)


def export(args):
    folder = args.out.resolve()
    if folder.is_relative_to(ROOT):
        raise ValueError("Keep layer exports outside the Sigil checkout")
    report = json.loads(DATA.read_bytes())
    crops, shapes, ml_license, deck_license = states(args.sources, DATA)
    geometry = polygons(crops, shapes)
    if args.report_only:
        features = []
        for state, crop in sorted(crops.items()):
            code = shapes[state][0]
            props = {**crop, "code":code, "observation":report["observation"],
                     "reportDate":report["reportDate"]}
            features.append({"type":"Feature", "properties":props, "geometry":geometry[code]})
        geo = folder / "corn-planting.geojson"
        folder.mkdir(parents=True, exist_ok=False)
        write(geo, {"type":"FeatureCollection", "features":features})
        write(folder / "source.json", {"reportSha256":REPORT,
              "mapRevisions":{k:PINS[k][0] for k in ("maplibre-gl-js","deck.gl")},
              "meaning":"USDA corn planting as a percent of acreage. Gap in percentage points."})
        with (folder / "licenses.txt").open("x", encoding="utf8") as file:
            file.write(ATTRIBUTION + "\n\n" + ml_license + "\n\n" + deck_license)
        print(geo)
        if any((args.tippecanoe, args.tippecanoe_wsl, args.tippecanoe_image)):
            vector_tiles(args, geo)
        return
    cutoff = utc(args.as_of)
    points = read_sites(args.sites, cutoff)
    if args.engine == "spatial":
        counts, method = spatial(points, geometry, args.spatial_extension)
    else:
        counts, method = python_overlay(points, geometry)
    matched = sum(counts[code] for code in geometry)
    if matched + counts["outside"] + counts["ambiguous"] != len(points):
        raise ValueError("Failed to assign one status to each site")
    rows = []
    for name in sorted(crops):
        code = shapes[name][0]
        n = counts[code]
        rows.append(dict(code=code, state=name, gap=crops[name]["gap"], count=n,
                         share=n/matched if matched else 0))
    envelope = dict(schemaVersion=1, kind="sigil.corn.state-exposure", unit="sites",
                    observation=report["observation"], reportDate=report["reportDate"],
                    asOf=cutoff.isoformat().replace("+00:00","Z"), inputCount=len(points),
                    matchedCount=matched, outsideCount=counts["outside"],
                    ambiguousCount=counts["ambiguous"], rows=rows)
    # Only aggregate properties and public state polygons leave memory.
    features = [{"type":"Feature", "properties":{**row, "observation":envelope["observation"],
                 "asOf":envelope["asOf"]}, "geometry":geometry[row["code"]]} for row in rows]
    folder.mkdir(parents=True, exist_ok=False)
    summary = folder / "state-exposure.json"
    write(summary, envelope)
    with (folder / "state-exposure.csv").open("x", newline="", encoding="utf8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    geo = folder / "state-exposure.geojson"
    write(geo, {"type":"FeatureCollection", "features":features})
    with (folder / "licenses.txt").open("x", encoding="utf8") as file:
        file.write(ATTRIBUTION + "\n\n" + ml_license + "\n\n" + deck_license)
    write(folder / "source.json", {"engine":method,"reportSha256":REPORT,
          "mapRevisions":{k:PINS[k][0] for k in ("maplibre-gl-js","deck.gl")},
          "summarySha256":hashlib.sha256(summary.read_bytes()).hexdigest(),
          "meaning":"State counts of supplied sites. No acreage or economic weighting."})
    print(summary)
    if any((args.tippecanoe, args.tippecanoe_wsl, args.tippecanoe_image)):
        vector_tiles(args, geo)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    mode = cli.add_mutually_exclusive_group(required=True)
    mode.add_argument("--sites", type=Path, help="Private dated WGS84 facility CSV")
    mode.add_argument("--report-only", action="store_true", help="Export public USDA polygons without sites")
    cli.add_argument("--as-of", help="Facility information cutoff, ISO timestamp with offset")
    cli.add_argument("--sources", type=Path, required=True, help="Folder containing the pinned map ZIPs")
    cli.add_argument("--out", type=Path, required=True, help="New output folder outside the Git checkout")
    cli.add_argument("--engine", choices=("spatial","python"), default="spatial")
    tiler = cli.add_mutually_exclusive_group()
    tiler.add_argument("--tippecanoe", type=Path, help="Trusted native Tippecanoe executable")
    tiler.add_argument("--tippecanoe-wsl", metavar="LINUX_PATH",
                       help="Absolute path to Tippecanoe in an existing WSL distribution")
    tiler.add_argument("--tippecanoe-image", metavar="IMAGE",
                       help="Installed local Docker image with a tippecanoe executable")
    cli.add_argument("--wsl-distro", help="Optional WSL distribution for --tippecanoe-wsl")
    cli.add_argument("--spatial-extension", type=Path,
                     help="Local signed Spatial .duckdb_extension matching this DuckDB build")
    args = cli.parse_args()
    if args.report_only and (args.as_of is not None or args.spatial_extension is not None):
        cli.error("--report-only needs neither a site cutoff nor a Spatial extension")
    if args.sites is not None and not args.as_of:
        cli.error("--sites requires --as-of")
    if args.spatial_extension is not None and args.engine != "spatial":
        cli.error("--spatial-extension requires --engine spatial")
    if args.tippecanoe_wsl is not None:
        path = PurePosixPath(args.tippecanoe_wsl)
        if os.name != "nt" or not path.is_absolute() or path.name != "tippecanoe":
            cli.error("--tippecanoe-wsl needs Windows and a Linux path ending in /tippecanoe")
    if args.wsl_distro is not None and (not args.tippecanoe_wsl or
            not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", args.wsl_distro)):
        cli.error("Supply a distribution name with --tippecanoe-wsl")
    if args.tippecanoe_image is not None and not re.fullmatch(
            r"[a-z0-9][a-zA-Z0-9._:@/-]*", args.tippecanoe_image):
        cli.error("Supply a local Docker image name")
    export(args)
