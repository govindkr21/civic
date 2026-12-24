import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.permissions import active_user
from app.core.db import get_db
from app.core.security import CurrentUser, get_current_user
from app.services import authority_service, publishing_service, verification
from app.services.publishing_service import enqueue_job  # noqa: F401  (also imported by admin.py)

router = APIRouter(tags=["publishing"])
PRIORITY = {"critical": "critical", "high": "high", "medium": "normal", "low": "low"}


class Preferences(BaseModel):
    identity_mode: Literal["anonymous", "public"]
    civic_feed: bool = True
    personal_x: bool = False
    official_x_requested: bool = False
    caption: str | None = Field(default=None, min_length=1, max_length=280)


@router.post("/reports/{report_id}/publishing-preferences")
def set_preferences(report_id: str, body: Preferences, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    rep = db.execute(text("""select id, user_id, status, ai_status, coalesce(edited_caption, ai_caption, description) as caption
        from reports where report_number = :n for update"""), {"n": report_id}).mappings().first()
    if not rep or str(rep["user_id"]) != user.id:
        raise HTTPException(404, "Report not found")
    if rep["status"] == "rejected":
        raise HTTPException(409, "A moderator did not approve this report, so it cannot be published")
    draft = rep["status"] in ("submitted", "ai_prepared", "ai_failed")
    if not draft and body.caption and body.caption.strip() != (rep["caption"] or "").strip():
        raise HTTPException(409, "The caption cannot be changed after the report has been submitted for publishing")
    if not (body.civic_feed or body.personal_x or body.official_x_requested):
        raise HTTPException(422, "Choose at least one place to publish")
    if body.personal_x and body.identity_mode == "anonymous":
        raise HTTPException(422, "Anonymous reports cannot be published through your personal X account")
    if body.personal_x and not db.execute(text("select 1 from social_accounts where user_id = :u and provider = 'x'"), {"u": user.id}).scalar():
        raise HTTPException(422, "Connect your X account first")

    ai = db.execute(text("select review_required, severity, civic_relevance from ai_verification_results where report_id = :r order by created_at desc limit 1"),
                    {"r": rep["id"]}).mappings().first()

    db.execute(text("update reports set identity_mode = :im, edited_caption = coalesce(:c, edited_caption) where id = :i"),
               {"im": body.identity_mode, "c": body.caption, "i": rep["id"]})
    db.execute(text("""insert into publishing_preferences (report_id, civic_feed, personal_x, official_x_requested)
        values (:r,:f,:p,:o) on conflict (report_id) do update set civic_feed = :f, personal_x = :p, official_x_requested = :o"""),
        {"r": rep["id"], "f": body.civic_feed, "p": body.personal_x, "o": body.official_x_requested})

    # Nothing reaches the feed before the AI has checked it. A draft is decided now if the AI has finished,
    # otherwise it waits ("verifying") and the AI worker finishes the job.
    if draft:
        new_status = verification.finalize(db, rep["id"])
        if new_status == "verifying":
            db.execute(text("insert into report_updates (report_id, kind, message) values (:r,'verifying','Received. Waiting for verification before it appears publicly')"), {"r": rep["id"]})
    else:
        new_status = rep["status"]

    out: dict = {"status": new_status, "jobs": []}
    if not draft and body.personal_x and new_status in ("published", "verified", "action_in_progress", "resolved"):
        out["jobs"].append({"channel": "personal_x",
                            "id": enqueue_job(db, rep["id"], "personal_x", user.id, None, publishing_service.compose_text(db, rep["id"], False))})
    if body.official_x_requested and new_status != "rejected":
        priority = PRIORITY.get((ai or {}).get("severity") or "medium", "normal")
        req = db.execute(text("select id from official_publish_requests where report_id = :r and status not in ('rejected','failed','cancelled') limit 1"),
                         {"r": rep["id"]}).scalar()
        if not req:
            req = db.execute(text("""insert into official_publish_requests (report_id, status, priority)
                values (:r, 'queued_for_review', :p) returning id"""), {"r": rep["id"], "p": priority}).scalar()
            db.execute(text("insert into report_updates (report_id, kind, message) values (:r,'official_requested','Official publication requested')"), {"r": rep["id"]})
        out["official_request_id"] = str(req)
        out["suggested_authorities"] = [{"name": a["name"], "handle": a["x_handle"]} for a in authority_service.discover(db, rep["id"])]
    db.commit()
    return out


@router.post("/reports/{report_id}/publish/personal-x", status_code=202)
def retry_personal(report_id: str, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    rep = db.execute(text("""select id from reports where report_number = :n and user_id = :u and identity_mode = 'public'
                             and status in ('published','verified','action_in_progress','resolved')"""),
                     {"n": report_id, "u": user.id}).scalar()
    if not rep:
        raise HTTPException(404, "Report not found, or it is anonymous or not yet public")
    job = enqueue_job(db, rep, "personal_x", user.id, None, publishing_service.compose_text(db, rep, False))
    db.commit()
    return {"job_id": job}


@router.get("/publishing/jobs/{job_id}")
def job_status(job_id: UUID, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.execute(text("""select j.id, j.channel, j.status, j.attempts, j.external_url, j.last_error from social_publish_jobs j
        join reports r on r.id = j.report_id where j.id = :j and r.user_id = :u"""), {"j": job_id, "u": user.id}).mappings().first()
    if not row:
        raise HTTPException(404, "Job not found")
    return row
