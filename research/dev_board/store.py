"""Private board shared by the CLI and dashboard. No provider or broker calls."""
from contextlib import contextmanager, closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import subprocess
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[2]
KINDS = ("work","wishlist","decision","parking","help","theo","research")


def location():
    if os.getenv("SIGIL_BOARD_DIR"):
        return Path(os.environ["SIGIL_BOARD_DIR"]).resolve()
    if not (ROOT/".git").exists():
        return Path.home()/".sigil-dev-board"
    common = subprocess.check_output(["git","rev-parse","--git-common-dir"], cwd=ROOT,text=True)
    return (ROOT/common.strip()).resolve()/"sigil-dev-board"


@contextmanager
def session(write=False):
    path = location()
    path.mkdir(parents=True,exist_ok=True)
    with closing(sqlite3.connect(path/"board.sqlite",timeout=10)) as db, db:
        for table in ("tasks","runs"):
            db.execute(f"CREATE TABLE IF NOT EXISTS {table}(id TEXT PRIMARY KEY, body TEXT)")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db


def archive():
    path = ROOT/".swarm/board.json"
    if not path.is_file():
        return []
    old = json.loads(path.read_text(encoding="utf-8-sig"))
    return [dict(id=t["id"],title=t["title"],owner=t.get("owner",""),
                 status=t["status"],updated_at=old.get("updated",""),scope=[],
                 note=" · ".join(str(t[k]) for k in ("assignment","review","validationStatus","artifact") if t.get(k)))
            for t in old["tasks"]]


def tasks(db):
    items = [json.loads(r[0]) for r in db.execute("SELECT body FROM tasks ORDER BY rowid DESC")]
    for t in items:
        t.setdefault("kind","work")
        t.setdefault("revision",len(t.get("history",[])))
    return sorted(items,key=lambda x:x["updated_at"],reverse=True)


def snapshot(db):
    return dict(version=1,tasks=tasks(db),archive=archive(),
                runs=[json.loads(r[0]) for r in db.execute("SELECT body FROM runs ORDER BY rowid DESC")])


def normalize(paths):
    keys=set()
    for raw in paths:
        value=raw.strip().replace(chr(92),"/")
        if not value or value.startswith("/") or any(c in value for c in ":*?[]") or ".." in value.split("/"):
            raise ValueError("Use literal repository paths")
        key=(ROOT/value).resolve().relative_to(ROOT).as_posix()
        if key=="." or key.casefold().split("/")[0]==".git":
            raise ValueError("Specify a project file or directory")
        keys.add(key)
    return sorted(keys)


def overlaps(left,right):
    for x in left:
        for y in right:
            a,b=x.casefold()+"/",y.casefold()+"/"
            if a.startswith(b) or b.startswith(a):
                return True
    return False


def clean(value,limit,required=False):
    if not isinstance(value,str) or len(value)>limit or (value and not value.isprintable()):
        raise ValueError(f"Use a single line up to {limit} characters")
    if required and not value.strip():
        raise ValueError("Missing title, owner or update")
    return value.strip()


def change(db,cmd,owner="",title="",kind="work",scope=None,note="",id="",revision=None):
    items=tasks(db)
    if cmd not in ("claim","queue","take","update","block","handoff","done","fail","resolve"):
        raise ValueError("Unknown action")
    who=clean(owner,80,cmd!="queue") or "coordinator"
    note=clean(note,2000,cmd not in ("queue","claim","take"))
    if cmd in ("queue","claim"):
        if kind not in KINDS or not isinstance(scope or [],list) or len(scope or [])>32:
            raise ValueError("Invalid category or paths")
        paths=normalize([clean(s,300,True) for s in scope or []])
        if kind=="work" and not paths:
            raise ValueError("Work requires at least one path")
        if kind=="research" and not note:
            raise ValueError("Include rule, data vintage, split and costs")
        title=clean(title,180,True)
        if any(t["kind"]==kind and t["title"].casefold()==title.casefold() and t["status"]!="done" for t in items):
            raise ValueError("An open card already has this title")
        task=dict(id=uuid4().hex[:12],title=title,kind=kind,scope=paths,owner="",history=[],
                  status="queued",note="",revision=0,failures=0)
    else:
        task=next((t for t in items if t["id"]==id),None)
        if not task or task["status"]=="done":
            raise ValueError("Unknown or closed task")
        if revision is not None and revision!=task["revision"]:
            raise ValueError("Card changed. Read the latest handoff before retrying.")
        if cmd=="take":
            if task["status"]!="queued":
                raise ValueError("Only queued work can be taken")
        elif not task["owner"] or task["owner"]!=who:
            raise ValueError("Current owner must hand off first")
        if task.get("stuck") and cmd in ("fail","update"):
            raise ValueError("Record a changed approach with resolve or hand off")
    if cmd in ("take","claim"):
        for t in items:
            if t["status"] in ("claimed","blocked") and overlaps(task["scope"],t["scope"]):
                raise ValueError(f"Overlap with {t['id']} held by {t['owner']}")
    if cmd=="fail":
        task["failures"]=task.get("failures",0)+1
    if cmd in ("resolve","done"):
        task["failures"]=0
    task["stuck"]=task.get("failures",0)>=2
    state={"queue":"queued","handoff":"queued","done":"done","block":"blocked"}.get(cmd,"claimed")
    if task["stuck"] and state=="claimed":
        state="blocked"
    at=datetime.now(timezone.utc).isoformat(timespec="seconds")
    task["history"].append(dict(at=at,actor=who,action=cmd,note=note))
    task.update(status=state,owner="" if state=="queued" else who,note=note or task["note"],
                updated_at=at,revision=task["revision"]+1)
    db.execute("INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
               (task["id"],json.dumps(task)))
    return task
