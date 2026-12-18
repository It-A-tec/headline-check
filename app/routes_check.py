"""Check a headline, and read or edit the signed-in user's history."""

import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from app.db import utcnow
from app.deps import client_ip, current_user, get_db, limit, require_user
from app.schemas import CheckOut, CheckRequest, HistoryItem, HistoryOut, SourceOut
from app.verify import DetectorUnavailable

router = APIRouter(prefix="/api", tags=["check"])


@router.post("/check", response_model=CheckOut, dependencies=[Depends(limit("check", "check_rate_per_min"))])
def check(
    body: CheckRequest,
    request: Request,
    user: sqlite3.Row | None = Depends(current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    try:
        result = request.app.state.verifier.verify(body.headline, client_ip(request))
    except DetectorUnavailable:
        raise HTTPException(status_code=503, detail="The detector is not available right now.")
    verdict, fake_prob = result.verdict, result.fake_prob

    check_id = None
    if user is not None:
        cur = db.execute(
            "INSERT INTO checks (user_id, headline, verdict, fake_prob, created_at) VALUES (?, ?, ?, ?, ?)",
            (user["id"], body.headline, verdict, fake_prob, utcnow()),
        )
        db.commit()
        check_id = cur.lastrowid
    return CheckOut(
        verdict=verdict,
        headline=body.headline,
        saved=user is not None,
        id=check_id,
        basis=result.basis,
        detail=result.detail,
        source=SourceOut(name=result.source.name, url=result.source.url) if result.source else None,
    )


@router.get("/history", response_model=HistoryOut)
def history(
    limit_: int = Query(20, alias="limit", ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
    user: sqlite3.Row = Depends(require_user),
    db: sqlite3.Connection = Depends(get_db),
):
    rows = db.execute(
        """SELECT id, headline, verdict, created_at FROM checks
           WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?""",
        (user["id"], limit_, offset),
    ).fetchall()
    total = db.execute("SELECT COUNT(*) FROM checks WHERE user_id = ?", (user["id"],)).fetchone()[0]
    return HistoryOut(items=[HistoryItem(**dict(r)) for r in rows], total=total)


@router.delete("/history/{check_id}", status_code=204)
def delete_one(check_id: int, user: sqlite3.Row = Depends(require_user), db: sqlite3.Connection = Depends(get_db)):
    cur = db.execute("DELETE FROM checks WHERE id = ? AND user_id = ?", (check_id, user["id"]))
    db.commit()
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="That check was not found.")
    return Response(status_code=204)


@router.delete("/history", status_code=204)
def clear_all(user: sqlite3.Row = Depends(require_user), db: sqlite3.Connection = Depends(get_db)):
    db.execute("DELETE FROM checks WHERE user_id = ?", (user["id"],))
    db.commit()
    return Response(status_code=204)
