import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.v1.publishing import enqueue_job
from app.core.db import get_db
from app.core.permissions import require_role
from app.core.security import CurrentUser
from app.services import authority_service, notification_service as notify, publishing_service

router = APIRouter(prefix="/admin", tags=["admin"])
staff = require_role("reviewer", "admin")
admin_only = require_role("admin")


class Decision(BaseModel):
    reason: str | None = Field(default=None, max_length=500)
    caption: str | None = Field(default=None, min_length=1, max_length=280)


class StatusUpdate(BaseModel):
    status: Literal["verified", "action_in_progress", "resolved"]
    message: str = Field(min_length=1, max_length=500)


class AuthorityIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    department: str | None = Field(default=None, max_length=120)
    categories: list[str] = Field(default=[], max_length=20)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_km: float = Field(default=25, gt=0, le=500)
    x_handle: str | None = Field(default=None, pattern=r"^(@?[A-Za-z0-9_]{1,15})?$")  # goes into public posts
    source_url: str | None = Field(default=None, max_length=500, pattern=r"^(https?://.+)?$")


def audit(db: Session, actor: str, action: str, target_type: str, target_id, detail: dict | None = None) -> None:
    db.execute(text("insert into moderation_actions (actor_id, action, target_type, target_id, detail) values (:a,:ac,:t,:i,cast(:d as jsonb))"),
               {"a": actor, "ac": action, "t": target_type, "i": target_id, "d": json.dumps(detail or {})})


@router.get("/review-queue")
def review_queue(_: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    return list(db.execute(text("""select q.id, q.status, q.priority, q.created_at, r.report_number, r.category,
          coalesce(r.edited_caption, r.ai_caption, r.description) as caption,
          (select media_url from report_media m where m.report_id = r.id limit 1) as media_url,
          (select severity from ai_verification_results a where a.report_id = r.id order by created_at desc limit 1) as severity
        from official_publish_requests q join reports r on r.id = q.report_id
        where q.status in ('queued_for_review','under_review','awaiting_evidence')
        order by case q.priority when 'critical' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, q.created_at"""
    )).mappings().all())


@router.get("/reports")
def all_reports(_: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    return list(db.execute(text("""select r.report_number, r.status, r.category, r.ai_status, r.created_at,
          coalesce(r.edited_caption, r.ai_caption, r.description) as caption from reports r order by r.created_at desc limit 200""")).mappings().all())


@router.get("/reports/{report_id}")
def report_detail(report_id: str, _: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    r = db.execute(text("""select id, report_number, status, category, description, ai_caption, edited_caption, identity_mode, captured_at,
          ST_Y(location::geometry) latitude, ST_X(location::geometry) longitude, gps_accuracy_m from reports where report_number = :n"""),
        {"n": report_id}).mappings().first()
    if not r:
        raise HTTPException(404, "Report not found")
    ai = db.execute(text("select * from ai_verification_results where report_id = :i order by created_at desc limit 1"), {"i": r["id"]}).mappings().first()
    media = db.execute(text("select media_url from report_media where report_id = :i"), {"i": r["id"]}).scalars().all()
    reqs = db.execute(text("select id, status, priority, review_reason from official_publish_requests where report_id = :i"), {"i": r["id"]}).mappings().all()
    auth = authority_service.discover(db, r["id"])
    return {**r, "media": media, "ai": ai, "requests": list(reqs), "authorities": [{k: str(v) if k == "id" else v for k, v in a.items()} for a in auth]}


def _request(db: Session, request_id: UUID):
    q = db.execute(text("select * from official_publish_requests where id = :i for update"), {"i": request_id}).mappings().first()
    if not q:
        raise HTTPException(404, "Request not found")
    return q


def _owner(db: Session, report_id):
    return db.execute(text("select user_id from reports where id = :i"), {"i": report_id}).scalar()


@router.post("/requests/{request_id}/approve")
def approve(request_id: UUID, body: Decision, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    q = _request(db, request_id)
    if q["status"] not in ("queued_for_review", "under_review", "awaiting_evidence"):
        raise HTTPException(409, f"Request is already {q['status']}")
    if body.caption:
        db.execute(text("update reports set edited_caption = :c where id = :r"), {"c": body.caption, "r": q["report_id"]})
    if db.execute(text("select status from reports where id = :r"), {"r": q["report_id"]}).scalar() == "rejected":
        raise HTTPException(409, "This report was rejected and cannot be posted")
    post_text = publishing_service.compose_text(db, q["report_id"], True)
    db.execute(text("update official_publish_requests set status = 'approved' where id = :i"), {"i": request_id})
    enqueue_job(db, q["report_id"], "official_x", None, q["id"], post_text)
    db.execute(text("insert into official_review_history (request_id, reviewer_id, action, note) values (:q,:u,'approved',:n)"), {"q": request_id, "u": user.id, "n": body.reason})
    db.execute(text("insert into report_updates (report_id, kind, message, is_official) values (:r,'official_approved','Approved for official publication',true)"), {"r": q["report_id"]})
    audit(db, user.id, "approve", "official_request", q["id"])
    notify.create(db, _owner(db, q["report_id"]), "official_approved", "Your report was approved for official publication", None, q["report_id"])
    db.commit()
    return {"status": "approved", "post_text": post_text}


@router.post("/requests/{request_id}/hold")
def hold(request_id: UUID, body: Decision, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    q = _request(db, request_id)
    if q["status"] not in ("queued_for_review", "under_review", "awaiting_evidence"):
        raise HTTPException(409, f"Request is already {q['status']}")
    db.execute(text("update official_publish_requests set status = 'awaiting_evidence', review_reason = :r where id = :i"), {"r": body.reason, "i": request_id})
    db.execute(text("insert into official_review_history (request_id, reviewer_id, action, note) values (:q,:u,'hold',:n)"), {"q": request_id, "u": user.id, "n": body.reason})
    audit(db, user.id, "hold", "official_request", q["id"], {"reason": body.reason})
    notify.create(db, _owner(db, q["report_id"]), "official_hold", "More evidence needed", body.reason, q["report_id"])
    db.commit()
    return {"status": "awaiting_evidence"}


@router.post("/requests/{request_id}/reject")
def reject(request_id: UUID, body: Decision, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    if not body.reason:
        raise HTTPException(422, "A rejection reason is required")
    q = _request(db, request_id)
    if q["status"] not in ("queued_for_review", "under_review", "awaiting_evidence"):
        raise HTTPException(409, f"Request is already {q['status']}")
    db.execute(text("update official_publish_requests set status = 'rejected', review_reason = :r where id = :i"), {"r": body.reason, "i": request_id})
    db.execute(text("insert into official_review_history (request_id, reviewer_id, action, note) values (:q,:u,'rejected',:n)"), {"q": request_id, "u": user.id, "n": body.reason})
    audit(db, user.id, "reject", "official_request", q["id"], {"reason": body.reason})
    notify.create(db, _owner(db, q["report_id"]), "official_rejected", "Official publication was declined", body.reason, q["report_id"])
    db.commit()
    return {"status": "rejected"}


@router.post("/reports/{report_id}/approve-feed")
def approve_feed(report_id: str, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    r = db.execute(text("update reports set status = 'published' where report_number = :n and status = 'flagged_for_review' returning id, user_id"), {"n": report_id}).mappings().first()
    if not r:
        raise HTTPException(404, "No flagged report with that id")
    db.execute(text("insert into report_updates (report_id, kind, message) values (:r,'published','Approved by a moderator and published')"), {"r": r["id"]})
    audit(db, user.id, "approve_feed", "report", r["id"])
    notify.create(db, r["user_id"], "ai_ready", "Your report is live", "An admin approved it and it is now visible to people nearby.", r["id"])
    pp = db.execute(text("select personal_x from publishing_preferences where report_id = :r"), {"r": r["id"]}).mappings().first()
    if pp and pp["personal_x"]:   # the user asked for X too: it goes out only now that an admin has approved it
        enqueue_job(db, str(r["id"]), "personal_x", r["user_id"], None, publishing_service.compose_text(db, str(r["id"]), False))
    db.commit()
    return {"status": "published"}


@router.post("/reports/{report_id}/reject-feed")
def reject_feed(report_id: str, body: Decision, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    r = db.execute(text("update reports set status = 'rejected' where report_number = :n returning id, user_id"), {"n": report_id}).mappings().first()
    if not r:
        raise HTTPException(404, "Report not found")
    audit(db, user.id, "reject_feed", "report", r["id"], {"reason": body.reason})
    notify.create(db, r["user_id"], "report_rejected", "Your report was not published", body.reason, r["id"])
    db.commit()
    return {"status": "rejected"}


@router.post("/reports/{report_id}/status")
def official_status(report_id: str, body: StatusUpdate, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    r = db.execute(text("""update reports set status = :s where report_number = :n
        and status in ('published','verified','action_in_progress','resolved') returning id, user_id"""), {"s": body.status, "n": report_id}).mappings().first()
    if not r:
        raise HTTPException(404, "No published report with that id")
    db.execute(text("insert into report_updates (report_id, kind, message, is_official) values (:r,:k,:m,true)"), {"r": r["id"], "k": body.status, "m": body.message})
    audit(db, user.id, "status_" + body.status, "report", r["id"])
    notify.create(db, r["user_id"], "status", f"Report {body.status.replace('_', ' ')}", body.message, r["id"])
    db.commit()
    return {"status": body.status}


@router.get("/analytics")
def analytics(_: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    def one(q): return db.execute(text(q)).scalar()
    return {
        "reports_total": one("select count(*) from reports"),
        "reports_24h": one("select count(*) from reports where created_at > now() - interval '24 hours'"),
        "pending_official": one("select count(*) from official_publish_requests where status in ('queued_for_review','under_review','awaiting_evidence')"),
        "flagged": one("select count(*) from reports where status = 'flagged_for_review'"),
        "critical_open": one("select count(*) from ai_verification_results where severity = 'critical'"),
        "failed_jobs": one("select count(*) from social_publish_jobs where status in ('failed','uncertain')"),
        "outbox_pending": one("select count(*) from outbox_events where status = 'pending'"),
        "outbox_dead": one("select count(*) from outbox_events where status = 'dead'"),
        "by_category": list(db.execute(text("select coalesce(category,'unknown') category, count(*) n from reports group by 1 order by n desc")).mappings().all()),
    }


@router.get("/audit-logs")
def audit_logs(_: CurrentUser = Depends(admin_only), db: Session = Depends(get_db)):
    return list(db.execute(text("select actor_id, action, target_type, target_id, detail, created_at from moderation_actions order by created_at desc limit 200")).mappings().all())


@router.get("/failed-jobs")
def failed_jobs(_: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    return list(db.execute(text("select id, channel, status, attempts, last_error, updated_at from social_publish_jobs where status in ('failed','uncertain') order by updated_at desc limit 100")).mappings().all())


@router.post("/jobs/{job_id}/retry")
def retry_job(job_id: UUID, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    """For 'uncertain' jobs a human must first check the platform for an existing post."""
    j = db.execute(text("update social_publish_jobs set status = 'pending', attempts = 0 where id = :i and status in ('failed','uncertain') returning id"), {"i": job_id}).scalar()
    if not j:
        raise HTTPException(404, "No failed job with that id")
    db.execute(text("insert into outbox_events (event_type, aggregate_id, payload) values ('publish.job', :a, '{}'::jsonb)"), {"a": j})
    audit(db, user.id, "retry_job", "publish_job", j)
    db.commit()
    return {"status": "pending"}


@router.get("/authorities")
def list_authorities(_: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    return list(db.execute(text("""select id, name, department, categories, x_handle, source_url, verified, radius_km,
        ST_Y(center::geometry) latitude, ST_X(center::geometry) longitude from authority_registry order by name""")).mappings().all())


@router.post("/authorities", status_code=201)
def add_authority(body: AuthorityIn, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    a = db.execute(text("""insert into authority_registry (name, department, categories, center, radius_km, x_handle, source_url)
        values (:n,:d,:c,ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography,:r,:h,:s) returning id"""),
        {"n": body.name, "d": body.department, "c": body.categories, "lon": body.longitude, "lat": body.latitude,
         "r": body.radius_km, "h": body.x_handle, "s": body.source_url}).scalar()
    audit(db, user.id, "add_authority", "authority", a)
    db.commit()
    return {"id": str(a), "verified": False}


@router.post("/authorities/{authority_id}/verify")
def verify_authority(authority_id: UUID, user: CurrentUser = Depends(admin_only), db: Session = Depends(get_db)):
    ok = db.execute(text("update authority_registry set verified = true, verified_by = :u, verified_at = now() where id = :i and source_url is not null returning id"),
                    {"u": user.id, "i": authority_id}).scalar()
    if not ok:
        raise HTTPException(422, "Authority not found, or it has no source URL to verify against")
    audit(db, user.id, "verify_authority", "authority", ok)
    db.commit()
    return {"verified": True}


@router.get("/flags")
def flags(_: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    """One row per reported post or comment."""
    return list(db.execute(text("""select (array_agg(f.id order by f.created_at))[1] as id, count(*) as count,
          string_agg(distinct f.reason, ', ') as reasons, string_agg(f.details, ' | ') as details,
          r.report_number, f.comment_id is not null as is_comment,
          coalesce(c.body, r.edited_caption, r.ai_caption, r.description) as content,
          (select media_url from report_media m where m.report_id = r.id limit 1) as media_url,
          min(f.created_at) as created_at
        from content_flags f join reports r on r.id = f.report_id left join comments c on c.id = f.comment_id
        where f.status = 'open' group by r.id, f.comment_id, c.body order by count(*) desc, min(f.created_at)""")).mappings().all())


def _flag(db: Session, flag_id: UUID) -> dict:
    f = db.execute(text("""select f.report_id, f.comment_id, coalesce(c.user_id, r.user_id) as author
        from content_flags f join reports r on r.id = f.report_id left join comments c on c.id = f.comment_id
        where f.id = :i and f.status = 'open' for update of f"""), {"i": flag_id}).mappings().first()
    if not f:
        raise HTTPException(404, "No open flag with that id")
    return dict(f)


def _close(db: Session, f: dict, status: str) -> None:
    db.execute(text("""update content_flags set status = :s where report_id = :r and status = 'open'
        and comment_id is not distinct from cast(:c as uuid)"""), {"s": status, "r": f["report_id"], "c": f["comment_id"]})


def _remove(db: Session, actor: str, f: dict) -> None:
    if f["comment_id"]:
        db.execute(text("update comments set hidden = true where id = :i"), {"i": f["comment_id"]})
        audit(db, actor, "remove_comment", "comment", f["comment_id"])
    else:
        db.execute(text("update reports set status = 'rejected' where id = :i"), {"i": f["report_id"]})
        db.execute(text("update social_publish_jobs set status = 'cancelled' where report_id = :i and status = 'pending'"), {"i": f["report_id"]})
        audit(db, actor, "remove_report", "report", f["report_id"])
    notify.create(db, f["author"], "report_rejected", "Content you posted was removed",
                  "It broke the Terms of Use.", f["report_id"])
    _close(db, f, "removed")


@router.post("/flags/{flag_id}/remove", status_code=204)
def remove_content(flag_id: UUID, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    _remove(db, user.id, _flag(db, flag_id))
    db.commit()


@router.post("/flags/{flag_id}/dismiss", status_code=204)
def dismiss_flag(flag_id: UUID, user: CurrentUser = Depends(staff), db: Session = Depends(get_db)):
    f = _flag(db, flag_id)
    if f["comment_id"]:
        db.execute(text("update comments set hidden = false where id = :i"), {"i": f["comment_id"]})
    else:  # restore only if it was hidden by user reports rather than held by AI screening
        db.execute(text("""update reports set status = 'published' where id = :i and status = 'flagged_for_review'
            and not coalesce((select review_required from ai_verification_results a where a.report_id = reports.id
                              order by created_at desc limit 1), false)"""), {"i": f["report_id"]})
    _close(db, f, "dismissed")
    audit(db, user.id, "dismiss_flag", "report", f["report_id"])
    db.commit()


@router.post("/flags/{flag_id}/suspend", status_code=204)
def suspend_author(flag_id: UUID, user: CurrentUser = Depends(admin_only), db: Session = Depends(get_db)):
    f = _flag(db, flag_id)
    if str(f["author"]) == user.id:
        raise HTTPException(422, "You cannot suspend yourself")
    db.execute(text("update profiles set suspended = true where id = :i"), {"i": f["author"]})
    audit(db, user.id, "suspend_user", "user", f["author"])
    _remove(db, user.id, f)
    db.commit()


@router.get("/suspended")
def suspended(_: CurrentUser = Depends(admin_only), db: Session = Depends(get_db)):
    return list(db.execute(text("select public_id as id, coalesce(display_name, username, 'Citizen') as name from profiles where suspended")).mappings().all())


@router.post("/suspended/{public_id}/restore", status_code=204)
def restore_user(public_id: UUID, user: CurrentUser = Depends(admin_only), db: Session = Depends(get_db)):
    uid = db.execute(text("update profiles set suspended = false where public_id = :p returning id"), {"p": public_id}).scalar()
    if not uid:
        raise HTTPException(404, "User not found")
    audit(db, user.id, "restore_user", "user", uid)
    db.commit()
