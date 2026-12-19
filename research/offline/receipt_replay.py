"""Generate a deterministic offline replay with DuckDB. No app, settings or provider imports.

Usage: python -I -B receipt_replay.py > replay.json
Requires DuckDB 2.0.1. Receipts are integer milliseconds from a fictional 16:00 ET.
"""
import json
import random
from math import sin
import duckdb

STEPS = (1, 5, 15, 60)
DURATION = 180
ESTIMATE = 130  # USD millions, invented, frozen before this entire window
RELEASES = [
    ("D01", "FIX", 63000, 68000, 123),
    ("D02", "FIX", 95000, 98000, 145),
    ("X01", "OTHER", 61000, 62500, 900),
]


def tape():
    rng = random.Random(1417)
    rows = []
    noise = 0
    for second in range(DURATION):
        if 80 <= second < 88 or 139 <= second < 141:
            continue
        for index, start in enumerate([75, 236, 431, 591, 838]):
            t = second + start / 1000
            noise = .94 * noise + rng.uniform(-3.5, 3.5)
            # This is a drawn scenario, with no causal or predictive interpretation.
            path = (10000 + 15*sin(t/7) + .48*t + noise -
                    97*min(1, max(0, (t-65)/9)) + 142*min(1, max(0,(t-99)/17)) -
                    .95*max(t-136,0))
            mid = round(path)
            at = second*1000 + start
            lag = rng.randrange(15, 140)
            if index == 4 and second % 9 == 2:
                lag += 855
            bid, ask = mid-2, mid+2
            if second in (48, 91, 131) and index==0:
                bid, ask = ask, bid
            row = (f"Q{second:03}-{index}",at,at+lag,bid,ask)
            rows.append(row)
            if index==2 and second%23==3:
                rows.append((row[0],at,at+lag+3000,bid,ask))
    return rows


def replay(rows=None, disclosures=None, *, audit_ms=()):
    """Replay one symbol and reporting period. Optional probes preserve the 1s UI grid."""
    quotes = tape() if rows is None else rows
    docs = RELEASES if disclosures is None else disclosures
    probes = set(audit_ms)
    if any(type(t) is not int or not 0 <= t <= DURATION*1000 for t in probes):
        raise ValueError("Invalid audit clock")
    with duckdb.connect(":memory:", config={
        "threads":"1", "enable_external_access":"false",
        "autoload_known_extensions":"false", "autoinstall_known_extensions":"false",
    }) as con:
        con.execute("CREATE TABLE raw(id VARCHAR, at_ms INT, received INT, bid INT, ask INT)")
        if quotes:
            con.executemany("INSERT INTO raw VALUES (?,?,?,?,?)", quotes)
        con.execute("CREATE TABLE releases(id VARCHAR, symbol VARCHAR, publication INT, received INT, sales INT)")
        if docs:
            con.executemany("INSERT INTO releases VALUES (?,?,?,?,?)", docs)
        if con.sql("""SELECT id FROM raw GROUP BY id
                    HAVING count(DISTINCT (at_ms,bid,ask))>1""").fetchall():
            raise ValueError("Conflicting quote identifier")
        if con.sql("""SELECT * FROM raw WHERE id IS NULL OR id='' OR at_ms IS NULL
                OR received IS NULL OR at_ms<0 OR received<at_ms""").fetchall():
            raise ValueError("Invalid quote clock")
        if con.sql("""SELECT * FROM releases WHERE publication>received OR publication IS NULL
                OR publication<0 OR received IS NULL OR sales IS NULL
                OR id IS NULL OR id='' OR symbol IS NULL OR symbol=''""").fetchall():
            raise ValueError("Invalid disclosure")
        # A feed can reuse its document ID on amendment. Publication identifies
        # the version within this single-period fixture. Never guess on a tie.
        if con.sql("""SELECT symbol FROM releases GROUP BY symbol,publication
                HAVING count(DISTINCT (id,sales))>1""").fetchall():
            raise ValueError("Ambiguous disclosure")
        con.execute("""CREATE VIEW effective AS
            WITH versions AS (
              SELECT id,publication,sales,min(received) AS received
              FROM releases WHERE symbol='FIX' GROUP BY id,publication,sales
            )
            SELECT * FROM versions
            QUALIFY publication=max(publication) OVER (
              ORDER BY received RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            )""")
        con.execute("""CREATE VIEW first_seen AS
            SELECT id,at_ms,min(received) AS received,bid,ask
            FROM raw GROUP BY id,at_ms,bid,ask""")
        con.execute("""CREATE VIEW usable AS SELECT *, (bid+ask)/200.0 AS mid
            FROM first_seen WHERE bid>0 AND ask>=bid""")
        con.execute(f"CREATE TABLE clock AS SELECT range*1000 AS ms FROM range(0,{DURATION+1})")
        extra = [(t,) for t in sorted(probes) if t % 1000]
        if extra:
            con.executemany("INSERT INTO clock VALUES (?)", extra)
        # The calendar, first receipt and a correction are three separate observations.
        frames = con.sql("""
          WITH seen AS (
            SELECT c.ms, d.id AS doc, d.sales, d.received AS report_ms
            FROM clock c ASOF LEFT JOIN effective d
              ON c.ms>=d.received
          ), observations AS (
            SELECT c.ms, arg_max(u.mid,(u.at_ms,u.id)) AS mid, max(u.at_ms) AS event_time
            FROM clock c LEFT JOIN usable u ON u.received<=c.ms
            GROUP BY c.ms
          ), quality AS (
            SELECT c.ms, count(r.id) AS messages, count(r.id)-count(DISTINCT r.id) AS duplicates,
              count(DISTINCT CASE WHEN (r.bid<=0 OR r.ask<r.bid OR r.ask IS NULL OR r.bid IS NULL)
                THEN r.id END) AS invalid
            FROM clock c LEFT JOIN raw r ON r.received<=c.ms GROUP BY c.ms
          )
          SELECT s.ms, doc, sales, report_ms, IF(s.ms-event_time<=2000,mid,NULL) AS mid,
                 s.ms-event_time AS age, messages, duplicates, invalid
          FROM seen s JOIN observations USING(ms) JOIN quality USING(ms) ORDER BY ms
        """)
        records = [dict(zip(frames.columns, r)) for r in frames.fetchall()]
        data = [dict(r, t=r["ms"]//1000) for r in records if r["ms"] % 1000 == 0]
        windows = {}
        for step in STEPS:
            width = step*1000
            # Closed candles never incorporate a late message. An event can be late for
            # a 1-second bin while still timely inside the 5-second bar containing it.
            bars = con.sql(f"""
              WITH b AS (SELECT range*{width} AS ends FROM range(1,{DURATION//step+1})),
              grouped AS (
                SELECT ((at_ms//{width})+1)*{width} AS ends, *
                FROM usable WHERE at_ms >= 0 AND at_ms < {DURATION*1000}
              )
              SELECT b.ends//1000 AS t, first(mid ORDER BY at_ms,id) AS o, max(mid) AS h,
                     min(mid) AS l, last(mid ORDER BY at_ms,id) AS c, count(g.id) AS n
              FROM b LEFT JOIN grouped g ON b.ends=g.ends AND g.received<b.ends
              GROUP BY b.ends ORDER BY b.ends
            """)
            series = [dict(zip(bars.columns, r)) for r in bars.fetchall()]
            late=con.sql(f"""SELECT received FROM usable
                WHERE received>=((at_ms//{width})+1)*{width} ORDER BY received""").fetchall()
            windows[str(step)] = {"bars":series,"late":[x[0] for x in late]}
        releases = [dict(id=i,published=p,received=r,sales=v) for i,p,r,v in
                    con.sql("SELECT id,publication,received,sales FROM effective ORDER BY received").fetchall()]
    return dict(seconds=DURATION,estimate=ESTIMATE,windows=windows,frames=data,
                reports=releases,duckdb=duckdb.__version__,symbol="FIX",fixture=True,
                audit=[r for r in records if r["ms"] in probes])


if __name__ == "__main__":
    print(json.dumps(replay(),allow_nan=False,separators=(",",":")))
