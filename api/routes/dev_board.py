"""Private task ledger. No command execution, uploads, or worker dispatch."""
from contextlib import closing
import sqlite3
import subprocess
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from research.dev_board import store


def _session(request: Request) -> bool:
    # Import settings only in the running app. Isolated tests inject a fake gate.
    from api.auth import verify_session
    from api.config.settings import settings

    if settings.auth_password:
        return verify_session(request.cookies.get("sigil_session"))
    local = {"localhost", "127.0.0.1", "::1"}
    forwarded = any(name == "forwarded" or name.startswith("x-forwarded-")
                    for name in request.headers)
    return bool(request.client and request.client.host in local
                and request.url.hostname in local and not forwarded)


def require_board(request: Request, response: Response):
    # The dashboard permits broad CORS. Protect reads as well as writes.
    origin = request.headers.get("origin")
    expected = f"{request.url.scheme}://{request.url.netloc}"
    if (request.headers.get("x-sigil-board") != "1"
            or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"
            or (origin is not None or request.method != "GET") and origin != expected):
        raise HTTPException(403, "Use the same-origin dashboard")
    if not _session(request):
        raise HTTPException(401, "Dashboard session required")
    response.headers["Cache-Control"] = "no-store"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"


router = APIRouter(prefix="/api/dev-board", tags=["dev board"],
                   dependencies=[Depends(require_board)])


class CardAction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    cmd: Literal["claim", "queue", "take", "update", "block", "handoff", "done", "fail", "resolve"]
    owner: str = Field(min_length=1, max_length=80)
    note: str = Field(default="", max_length=2000)
    id: str = Field(default="", max_length=64)
    revision: int | None = Field(default=None, ge=0)
    title: str = Field(default="", max_length=180)
    kind: str = Field(default="work", max_length=32)
    scope: list[str] = Field(default_factory=list, max_length=32)

    @model_validator(mode="after")
    def check_target(self):
        if self.cmd in {"queue", "claim"}:
            if self.id or self.revision is not None:
                raise ValueError("New cards have no previous revision")
        elif not self.id or self.revision is None:
            raise ValueError("Current card ID and revision required")
        return self


@router.get("")
def read_board():
    """Polling must never initialize a missing board or run schema changes."""
    try:
        path = store.location() / "board.sqlite"
        if not path.exists():
            return dict(version=1, tasks=[], runs=[], archive=store.archive())
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
            db.execute("BEGIN")
            return store.snapshot(db)
    except (OSError, ValueError, KeyError, sqlite3.Error, subprocess.SubprocessError):
        raise HTTPException(503, "Board unavailable") from None


@router.post("")
def update_board(action: CardAction):
    try:
        with store.session(write=True) as db:
            return store.change(db, **action.model_dump())
    except ValueError as exc:
        # Keep repository and filesystem details out of HTTP error messages.
        detail = str(exc)
        if not detail.startswith(("Overlap with ", "Card changed.", "An open card ",
                                  "Current owner ", "Unknown or closed ", "Only queued ",
                                  "Record a changed ", "Use a single line ", "Missing title",
                                  "Include rule,", "Work requires ", "Use literal repository ",
                                  "Specify a project ")):
            detail = "Invalid card or file path"
        raise HTTPException(409, detail) from None
    except (OSError, sqlite3.Error, subprocess.SubprocessError):
        raise HTTPException(503, "Board unavailable") from None
