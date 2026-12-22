"""Reporting and blocking of user-generated content (required for app stores).

Privacy rule: blocking never touches anonymous reports, and an anonymous reporter's replies cannot be used to
block them. Otherwise blocking would reveal which anonymous posts and names belong to the same person."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.v1.reports import _visible
from app.core.db import get_db
from app.core.ratelimit import limit
from app.core.security import CurrentUser, get_current_user

router = APIRouter(tags=["safety"])
AUTO_HIDE_AFTER = 3  # different people reporting the same thing hides it until a moderator looks


class Flag(BaseModel):
    reason: Literal["spam", "abusive", "false_information", "private_information", "other"]
    details: str | None = Field(default=None, max_length=500)


def _comment(db: Session, comment_id: UUID, user_id: str) -> dict:
    c = db.execute(text("""select c.id, c.user_id, r.report_number, r.user_id as report_owner, r.identity_mode
        from comments c join reports r on r.id = c.report_id where c.id = :i"""), {"i": comment_id}).mappings().first()
    if not c:
        raise HTTPException(404, "Comment not found")
    _visible(db, c["report_number"], user_id)
    return dict(c)


def _save_flag(db: Session, user_id: str, report_id, comment_id, body: Flag) -> int:
    db.execute(text("""insert into content_flags (reporter_id, report_id, comment_id, reason, details)
        values (:u,:r,:c,:why,:d) on conflict (reporter_id, report_id, comment_id) do nothing"""),
        {"u": user_id, "r": report_id, "c": comment_id, "why": body.reason, "d": body.details})
    return db.execute(text("""select count(*) from content_flags where report_id = :r and status = 'open'
        and comment_id is not distinct from cast(:c as uuid)"""), {"r": report_id, "c": comment_id}).scalar()


@router.post("/reports/{report_id}/flag", status_code=204, dependencies=[Depends(limit("flag", 30, 3600))])
def flag_report(report_id: str, body: Flag, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rid = _visible(db, report_id, user.id)
    if str(db.execute(text("select user_id from reports where id = :i"), {"i": rid}).scalar()) == user.id:
        raise HTTPException(422, "This is your own report")
    if _save_flag(db, user.id, rid, None, body) >= AUTO_HIDE_AFTER:
        db.execute(text("update reports set status = 'flagged_for_review' where id = :i and status = 'published'"), {"i": rid})
    db.commit()


@router.post("/comments/{comment_id}/flag", status_code=204, dependencies=[Depends(limit("flag", 30, 3600))])
def flag_comment(comment_id: UUID, body: Flag, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    c = _comment(db, comment_id, user.id)
    if str(c["user_id"]) == user.id:
        raise HTTPException(422, "This is your own comment")
    rid = db.execute(text("select report_id from comments where id = :i"), {"i": comment_id}).scalar()
    if _save_flag(db, user.id, rid, comment_id, body) >= AUTO_HIDE_AFTER:
        db.execute(text("update comments set hidden = true where id = :i"), {"i": comment_id})
    db.commit()


def _block(db: Session, me: str, other) -> None:
    if str(other) == me:
        raise HTTPException(422, "You cannot block yourself")
    db.execute(text("insert into blocked_users (blocker_id, blocked_id) values (:a,:b) on conflict do nothing"), {"a": me, "b": other})
    db.commit()


@router.post("/reports/{report_id}/block", status_code=204)
def block_author(report_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rid = _visible(db, report_id, user.id)
    r = db.execute(text("select user_id, identity_mode from reports where id = :i"), {"i": rid}).mappings().one()
    if r["identity_mode"] != "public":
        raise HTTPException(422, "Anonymous authors cannot be blocked. Report the post to hide it.")
    _block(db, user.id, r["user_id"])


@router.post("/comments/{comment_id}/block", status_code=204)
def block_commenter(comment_id: UUID, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    c = _comment(db, comment_id, user.id)
    if c["identity_mode"] == "anonymous" and c["user_id"] == c["report_owner"]:
        raise HTTPException(422, "Anonymous authors cannot be blocked. Report the comment to hide it.")
    _block(db, user.id, c["user_id"])


@router.get("/users/blocked")
def blocked(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text("""select p.public_id as id, coalesce(p.display_name, 'Citizen') as name
        from blocked_users b join profiles p on p.id = b.blocked_id where b.blocker_id = :u order by b.created_at desc"""),
        {"u": user.id}).mappings().all())


@router.delete("/users/blocked/{public_id}", status_code=204)
def unblock(public_id: UUID, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(text("""delete from blocked_users where blocker_id = :u
        and blocked_id = (select id from profiles where public_id = :p)"""), {"u": user.id, "p": public_id})
    db.commit()
