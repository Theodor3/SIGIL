"""Build a separate DuckDB research database and the small offline web projection."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FILES = {
    "PredictorLSretWide.parquet": "fc01df25d4383153cb3ae9e0dd730cc34b6d15a5207abeff09f34beda45bca58",
    "SignalDoc.csv": "0ceb11020c2138c2477b732948beaac2e67ccaad8428753e3a79af2bb5ea0178",
}


def make_database(db, folder, source):
    db.execute("SET threads=2")
    db.execute("CREATE TABLE studies(id VARCHAR PRIMARY KEY,title VARCHAR,type VARCHAR,"
               "stage VARCHAR,status VARCHAR,ticker VARCHAR,next_action VARCHAR)")
    db.executemany("INSERT INTO studies VALUES (?,?,?,?,?,?,?)", source["studies"])
    db.execute("CREATE TABLE equity(period VARCHAR,cost INTEGER,day DATE,strategy DOUBLE,"
               "benchmark DOUBLE,PRIMARY KEY(period,cost,day))")
    for run in source["runs"]:
        db.execute("""INSERT INTO equity SELECT ?,?, e.date::DATE, e.strategy, e.benchmark
                    FROM (SELECT unnest(from_json(?, '[{"date":"VARCHAR","strategy":"DOUBLE",
                    "benchmark":"DOUBLE"}]')) AS e)""",
                   [run["period"], run["cost"], json.dumps(run["equity"])])
    db.execute("""CREATE TABLE factors AS SELECT Acronym AS factor, LongDescription AS label,
                 "Cat.Data" AS category, Authors AS authors, Year::INTEGER AS published
                 FROM read_csv(?,header=true,all_varchar=true) WHERE "Cat.Signal"='Predictor'""",
               [str(folder / "SignalDoc.csv")])
    db.execute("CREATE TEMP TABLE wide AS SELECT * FROM read_parquet(?)",
               [str(folder / "PredictorLSretWide.parquet")])
    db.execute("""CREATE TABLE factor_returns AS
        SELECT date::DATE AS day, factor, ret_pct FROM wide
        UNPIVOT INCLUDE NULLS (ret_pct FOR factor IN (COLUMNS(* EXCLUDE (date))))""")
    db.execute("ALTER TABLE factor_returns ADD PRIMARY KEY(day, factor)")
    db.execute("ALTER TABLE factors ADD PRIMARY KEY(factor)")
    db.execute((HERE / "views.sql").read_text(encoding="utf-8"))
    db.execute("CREATE TABLE provenance(dataset VARCHAR, sha256 VARCHAR)")
    db.executemany("INSERT INTO provenance VALUES (?,?)", [
        *FILES.items(), ("study list", source["studyHash"]),
        ("diversified-history.json", hashlib.sha256(
            (ROOT / "web/public/research/diversified-history.json").read_bytes()).hexdigest())])
    counts = db.execute("""SELECT count(DISTINCT day), count(DISTINCT r.factor),
        count(ret_pct),count(f.factor),count(*) FROM factor_returns r LEFT JOIN factors f ON f.factor=r.factor""").fetchone()
    if counts != (1200, 212, 175529, 254400, 254400) or db.execute("SELECT count(*) FROM factors").fetchone()[0] != 212:
        raise ValueError(f"Unexpected release coverage {counts}")
    dates = db.execute("""SELECT DISTINCT m.day FROM monthly m
        WHERE period='full' AND cost=10 AND day<='2025-12-31' ORDER BY m.day""").fetchall()
    db.execute("CREATE TEMP TABLE calendar AS SELECT DISTINCT day FROM monthly WHERE "
               "period='full' AND cost=10 AND day<='2025-12-31'")
    panel = db.execute("""SELECT factor, label, category, authors, published,
        list(round(ret_pct, 9) ORDER BY day)
        FROM calendar JOIN factor_returns USING(day) JOIN factors USING(factor)
        GROUP BY ALL ORDER BY factor""").fetchall()
    if len(dates) != 99 or len(panel) != 212 or any(len(row[-1]) != len(dates) for row in panel):
        raise ValueError("Sigil and the pinned factor calendar disagree")
    # Record ALL correlations to allow independent parity checks against the TS view.
    checks = db.execute("""SELECT period,cost,factor,months,round(trend_r,8),
        round(fixed_r,8),round(active_r,8) FROM factor_overlap WHERE months>=24
        ORDER BY period,cost,factor""").fetchall()
    return {"release": "2026.10", "engine": "DuckDB " + duckdb.__version__,
            "model": source["version"], "study": "DIVERSIFIED-WORKBENCH-001",
            "dates": [d[0].isoformat() for d in dates],
            "factors": [dict(zip(("id","name","category","authors","year","returns"), r)) for r in panel]}, checks


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("inputs", type=Path)
    cli.add_argument("output", type=Path, help="New folder outside Sigil")
    args = cli.parse_args()
    for name, digest in FILES.items():
        if hashlib.sha256((args.inputs / name).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Changed input {name}. Review release and attribution first.")
    if args.output.resolve().is_relative_to(ROOT):
        cli.error("Keep the local analytical database outside Git")
    model = json.loads(subprocess.check_output(["node", str(HERE / "strategy.mjs")], cwd=ROOT))
    args.output.mkdir(parents=True, exist_ok=False)
    with duckdb.connect(str(args.output / "sigil-research.duckdb")) as db:
        panel, checks = make_database(db, args.inputs.resolve(), model)
        for row in db.execute("""SELECT period,cost,count(*),max(months) FROM factor_overlap WHERE months>=24
                                GROUP BY ALL ORDER BY period,cost""").fetchall():
            print(*row)
    for name, data in [("factorPanel.json", panel), ("factorParity.json", checks)]:
        (args.output / name).write_text(json.dumps(data, separators=(",",":"), allow_nan=False),
                                       encoding="utf-8")
    print(f"Saved {len(model['studies'])} studies, {len(panel['factors'])} factors and {len(checks)} comparisons")


if __name__ == "__main__":
    main()
