"""Dev Board uses the dashboard session or direct local development."""
from urllib.parse import urlsplit
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from api.config.settings import settings
from research.dev_board.store import change, session, snapshot


def access(request: Request, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    if request.headers.get("x-sigil-board") != "1":
        raise HTTPException(403, "Use the dashboard")
    origin = request.headers.get("origin")
    if request.headers.get("sec-fetch-site","same-origin") != "same-origin":
        raise HTTPException(403, "Same-origin requests only")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(403, "Use the same dashboard host")
    if request.method == "POST" and not origin:
        raise HTTPException(403, "Missing browser origin")
    if not settings.auth_password:
        local = {"127.0.0.1","::1","localhost"}
        if not request.client or request.client.host not in local or request.url.hostname not in local:
            raise HTTPException(403, "Use loopback or configure dashboard authentication")


router = APIRouter(prefix="/api/dev-board",tags=["dev-board"],dependencies=[Depends(access)])


class CardAction(BaseModel):
    cmd: str
    title: str = ""
    kind: str = "work"
    owner: str
    scope: list[str] | None = None
    note: str = ""
    id: str = ""
    revision: int | None = None


@router.get("")
def read_board():
    with session() as db:
        return snapshot(db)


@router.post("")
def save_card(action: CardAction):
    if action.cmd not in ("claim","queue") and action.revision is None:
        raise HTTPException(400,"Missing revision")
    try:
        with session(write=True) as db:
            return change(db,**action.model_dump())
    except ValueError as error:
        raise HTTPException(409,str(error)) from error
