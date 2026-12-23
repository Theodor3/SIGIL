"""Read Sigil's offline DuckDB lab from a separate process and return JSON."""
import argparse
import json
from pathlib import Path

import duckdb


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("database", type=Path)
    cli.add_argument("--period", choices=["full", "recent"], default="full")
    cli.add_argument("--cost", choices=[10, 25], type=int, default=10)
    cli.add_argument("--series", choices=["active", "trend", "fixed"], default="active")
    cli.add_argument("--limit", type=int, default=12)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--desk", type=Path, metavar="NEW.desk.json",
                      help="Write ranked matches for Perspective or FINOS instead of printing rows")
    mode.add_argument("--study", help="Search prior studies by symbol, title or id")
    mode.add_argument("--factor", help="Read all aligned months for an exact factor id")
    mode.add_argument("--lookup", help="Find published factors by id, author or label")
    args = cli.parse_args()
    if not 1 <= args.limit <= 212:
        cli.error("Limit must be between 1 and 212")
    with duckdb.connect(str(args.database), read_only=True, config={"enable_external_access": False}) as db:
        if args.desk is not None:
            dest = args.desk.expanduser().resolve()
            if dest.is_relative_to(Path(__file__).resolve().parents[2]) or not dest.name.endswith(".desk.json"):
                cli.error("Use a new .desk.json path outside this checkout")
            field, title = {"active": ("active_r", "Trend minus fixed"),
                            "trend": ("trend_r", "Trend"), "fixed": ("fixed_r", "Fixed mix")}[args.series]
            # Intersect the ETF calendar with the factor calendar, including dates with null returns.
            result = db.execute(f"""
                WITH sample AS (
                    SELECT count(*) AS possible FROM monthly
                    WHERE period=? AND cost=? AND day IN (SELECT day FROM factor_returns)
                )
                SELECT category, factor, label, cost, strftime(first_day,'%Y-%m'), strftime(last_day,'%Y-%m'),
                       months, possible-months, {field}, abs({field})
                FROM factor_overlap JOIN factors USING(factor) CROSS JOIN sample
                WHERE period=? AND cost=? AND months>=24 AND isfinite({field})
                ORDER BY abs({field}) DESC, factor LIMIT ?
                """, [args.period, args.cost, args.period, args.cost, args.limit])
            columns = ("Category", "Factor", "Name", "FeeBps", "FirstMonth", "LastMonth",
                       "Months", "Missing", "Correlation", "AbsoluteR")
            rows = [dict(zip(columns, values), Strategy=title) for values in result.fetchall()]
            if not rows:
                cli.error("No eligible comparisons for this period")
            payload = json.dumps({
                "schema": "sigil.desk.v1", "kind": "factors",
                "title": f"{title} / {args.period} / {args.cost} bps per side",
                "description": "OSAP published portfolios vs. Sigil. Ranked by absolute correlation. "
                               "At least 24 matched months. Correlation is unitless.",
                "rows": rows,
            }, allow_nan=False)
            with dest.open("x", encoding="utf-8") as out_file:
                out_file.write(payload + "\n")
            print(json.dumps({"file": str(dest), "kind": "factors", "rows": len(rows)}))
            return
        if args.study is not None:
            res = db.execute("""SELECT id,title,ticker,status,next_action FROM studies
                WHERE contains(lower(concat_ws(' ', id,title,ticker)),lower(?)) ORDER BY id LIMIT ?""",
                             [args.study, args.limit])
        elif args.lookup is not None:
            res = db.execute("""SELECT * FROM factors
                WHERE contains(lower(concat_ws(' ', factor,label,authors)),lower(?)) ORDER BY factor LIMIT ?""",
                             [args.lookup, args.limit])
        elif args.factor is not None:
            res = db.execute("""SELECT factor,day,previous_day,trend_pct,fixed_pct,active_pp,ret_pct
                FROM aligned WHERE period=? AND cost=? AND factor=? ORDER BY day""",
                             [args.period, args.cost, args.factor])
        else:
            # The only interpolated identifier comes from the three fixed choices above.
            r = {"active":"active_r","trend":"trend_r","fixed":"fixed_r"}[args.series]
            res = db.execute(f"""SELECT factor, label, months, first_day,last_day,{r} AS correlation
                FROM factor_overlap JOIN factors USING(factor)
                WHERE period=? AND cost=? AND months>=24 AND isfinite({r})
                ORDER BY abs({r}) DESC,factor LIMIT ?""", [args.period,args.cost,args.limit])
        names = [field[0] for field in res.description]
        records = [dict(zip(names,row)) for row in res.fetchall()]
        out = {"study":"DIVERSIFIED-WORKBENCH-001","period":args.period,
               "cost_bps_per_side":args.cost,"series":args.series,
               "meaning":"Historical correlation only. Each factor uses its own matching months.",
               "rows":records}
        if args.study is not None or args.lookup is not None:
            out = {"catalog":"studies" if args.study is not None else "factors","rows":records}
        print(json.dumps(out, default=str, allow_nan=False, indent=2))


if __name__ == "__main__":
    main()
