"""Shared local agent log. Run from the Sigil repository root."""
import argparse
import hashlib
import json
import os
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from .store import KINDS, change, location, session, snapshot


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def parse():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    for cmd in ("claim", "queue", "take", "update", "block", "handoff", "done", "fail", "resolve"):
        t = sub.add_parser(cmd)
        if cmd in ("claim", "queue"):
            t.add_argument("title")
            t.add_argument("--scope", action="append", default=[])
            t.add_argument("--kind", choices=KINDS, default="work")
        else:
            t.add_argument("id")
        t.add_argument("--owner", required=cmd!="queue", default="coordinator")
        t.add_argument("--note", default="", required=cmd in ("update","block","handoff","done"))
    sub.add_parser("status")
    sub.add_parser("watch")
    sub.add_parser("export").add_argument("file", nargs="?", default="dev-board.json")
    r = sub.add_parser("run")
    r.add_argument("file")
    r.add_argument("--benchmark", default="SPY")
    r.add_argument("--split", required=True)
    r.add_argument("--cost-bps", type=float, default=10)
    r.add_argument("--source", default="local CSV, origin unverified")
    a = p.parse_args()
    for k,v in vars(a).items():
        if isinstance(v,str) and (k!="note" or v or a.cmd in ("block","handoff","done","update")):
            if not v.strip() or not v.isprintable():
                p.error(f"Expected a nonempty single line for {k}")
            setattr(a,k,v.strip())
    return a


def research(a):
    from . import engine
    data = Path(a.file).read_bytes()
    sha = lambda raw: hashlib.sha256(raw).hexdigest()
    meta = dict(input_sha256=sha(data),engine_sha256=sha(Path(engine.__file__).read_bytes()),
                split=a.split,benchmark=a.benchmark.upper(),cost_bps=a.cost_bps)
    key = sha(json.dumps(meta,sort_keys=True).encode())
    with session() as db:
        existing=db.execute("SELECT body FROM runs WHERE id=?",(key,)).fetchone()
        if existing:
            return json.loads(existing[0])
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/"prices.csv"
        path.write_bytes(data)
        results = engine.evaluate(str(path),a.split,a.benchmark,a.cost_bps)
    return dict(**meta,id=key,source=a.source,created_at=now(),results=results)


def write(path,body):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False,mode="w",encoding="utf8") as f:
        f.write(body)
    os.replace(f.name,path)


def main():
    a = parse()
    if a.cmd=="watch":
        from .watch import serve
        def current():
            with session() as db:
                return snapshot(db)
        return serve(current)
    run = research(a) if a.cmd=="run" else None
    with session(write=a.cmd!="status") as db:
        if run:
            result=db.execute("INSERT OR IGNORE INTO runs VALUES(?,?)",(run["id"],json.dumps(run,allow_nan=False)))
            print("Recorded" if result.rowcount else "Already recorded",run["id"],len(run["results"]),"rules")
        elif a.cmd not in ("status","export"):
            t=change(db,**vars(a))
            print(t["id"],t["status"],t["title"])
            return
        board=snapshot(db)
        if a.cmd=="status":
            print(location(),len(board["runs"]),"runs",len(board["archive"]),"archived cards")
            for t in board["tasks"]:
                print(t["updated_at"],t["id"],t["kind"],t["status"],t["owner"] or "-",t["title"],t["scope"],t["note"])
        if a.cmd in ("run","export"):
            path = Path("dev-board.json" if run else a.file)
            if path.suffix!=".json" or path.is_symlink():
                raise ValueError("Expected a JSON export path")
            if path.exists():
                old = json.loads(path.read_text(encoding="utf8"))
                if not isinstance(old,dict) or old.get("format")!="sigil.dev-board":
                    raise ValueError("Refusing to overwrite unrelated file")
            write(path,json.dumps(dict(**board,format="sigil.dev-board"),allow_nan=False))
            print(path.resolve())


if __name__=="__main__":
    try:
        main()
    except (ValueError,OSError,sqlite3.Error) as error:
        raise SystemExit(str(error))
