"""Generate PlantingMap's shared-border pairs with a local signed DuckDB extension.

Run from the Sigil root:
    python -B research/spatial_layers/neighbors.py --sources MAP_ARCHIVE_FOLDER \
        --spatial-extension PATH_TO_SIGNED_SPATIAL_EXTENSION
"""

import argparse
import json
from pathlib import Path
import sys

import duckdb

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from research.atlas.build import PINS, REPORT, states
from research.spatial_layers.build import DATA, polygons

DESTINATION = ROOT / "web/src/components/PlantingMap/neighbors.json"

# The lines are in degrees. Only the presence of a shared segment matters.
# Measuring the intersection of the outlines excludes point-only contacts
# and avoids interpreting an overlapping polygon's perimeter as a border.
BORDERS = """
WITH outlines AS MATERIALIZED (
    SELECT code, ST_Boundary(ST_MakeValid(ST_GeomFromGeoJSON(shape))) AS line
    FROM states
)
SELECT a.code, b.code
FROM outlines a JOIN outlines b ON a.code < b.code
WHERE ST_Length(ST_Intersection(a.line, b.line)) > 0
ORDER BY a.code, b.code
"""


def generate(sources: Path, extension: Path):
    extension = extension.resolve(strict=True)
    if not extension.is_file() or extension.suffix.lower() != ".duckdb_extension":
        raise ValueError("Expected a signed Spatial .duckdb_extension file")
    crops, shapes, _, _ = states(sources, DATA)
    geometry = polygons(crops, shapes)
    with duckdb.connect(":memory:", config={
        "autoload_known_extensions": False,
        "autoinstall_known_extensions": False,
        "allow_unsigned_extensions": False,
    }) as db:
        db.execute("LOAD '" + extension.as_posix().replace("'", "''") + "'")
        db.execute("SET enable_external_access = false")
        db.execute("CREATE TABLE states(code VARCHAR, shape VARCHAR)")
        db.executemany("INSERT INTO states VALUES (?, ?)",
                       [(code, json.dumps(shape)) for code, shape in geometry.items()])
        pairs = db.execute(BORDERS).fetchall()
    data = {
        "observation": json.loads(DATA.read_bytes())["observation"],
        "reportSha256": REPORT,
        "mapRevisions": {key: PINS[key][0] for key in ("maplibre-gl-js", "deck.gl")},
        "engine": "DuckDB Spatial " + duckdb.__version__,
        "sharedBorders": pairs,
    }
    DESTINATION.write_text(json.dumps(data, indent=2) + "\n", encoding="utf8")
    print(f"Wrote {len(pairs)} shared borders for {len(geometry)} states to {DESTINATION}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", required=True, type=Path, help="Pinned map ZIP folder")
    cli.add_argument("--spatial-extension", required=True, type=Path, help="Signed local Spatial binary")
    args = cli.parse_args()
    generate(args.sources, args.spatial_extension)
