import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core import crypto
from app.core.config import settings
from app.services import authority_service as auth_svc, notification_service as notify
from app.social import x_provider
from app.social.base import PublishError, UncertainPublish

MAX_ATTEMPTS = 5


def enqueue_job(db: Session, report_id, channel: str, user_id, request_id, text_: str) -> str:
    job = db.execute(text("""insert into social_publish_jobs (report_id, channel, user_id, request_id, text)
        values (:r,:c,:u,:q,:t) on conflict (report_id, channel) do update set text = excluded.text,
          status = case when social_publish_jobs.status in ('failed','cancelled') then 'pending' else social_publish_jobs.status end,
          attempts = case when social_publish_jobs.status in ('failed','cancelled') then 0 else social_publish_jobs.attempts end
        returning id"""), {"r": report_id, "c": channel, "u": user_id, "q": request_id, "t": text_}).scalar()
    db.execute(text("insert into outbox_events (event_type, aggregate_id, payload) values ('publish.job', :a, cast(:p as jsonb))"),
               {"a": job, "p": json.dumps({"job_id": str(job)})})
    return str(job)


def compose_text(db: Session, report_id: str, official: bool) -> str:
    r = db.execute(text("""select report_number, coalesce(edited_caption, ai_caption, description, 'Civic issue reported') cap
                           from reports where id = :i"""), {"i": report_id}).mappings().one()
    mentions = " ".join(auth_svc.tags_for(auth_svc.discover(db, report_id)))  # verified registry handles only
    tags = " ".join(x for x in ("#CivicVigilance", mentions) if x)
    # No web link in the post: X charges far more for a post that contains a link, and the hashtag is enough.
    budget = 280 - len(tags) - 1  # 1 for the space
    return r["cap"][:max(budget, 40)].rstrip() + " " + tags



def _get_account(db: Session, provider_key: str, user_id: str | None):
    q = "select * from social_accounts where provider = :p and " + ("user_id = :u" if user_id else "true") + \
        " order by created_at desc limit 1"
    return db.execute(text(q), {"p": provider_key, "u": user_id}).mappings().first()


def _fresh_token(db: Session, acct) -> str:
    exp = acct["expires_at"]
    if exp and exp <= datetime.now(timezone.utc) + timedelta(minutes=2) and acct["refresh_token_enc"]:
        t = x_provider.refresh(crypto.decrypt(acct["refresh_token_enc"]))
        db.execute(text("""update social_accounts set access_token_enc=:a, refresh_token_enc=coalesce(:r, refresh_token_enc),
                           expires_at=:e where id=:i"""),
                   {"a": crypto.encrypt(t["access_token"]), "r": crypto.encrypt(t["refresh_token"]) if t.get("refresh_token") else None,
                    "e": t["expires_at"], "i": acct["id"]})
        db.commit()
        return t["access_token"]
    return crypto.decrypt(acct["access_token_enc"])


def process_job(db: Session, job_id: str) -> None:
    job = db.execute(text("select * from social_publish_jobs where id = :i for update"), {"i": job_id}).mappings().one()
    if job["status"] not in ("pending",):
        return  # already handled, uncertain, or cancelled: never double-post
    if job["external_post_id"]:  # a post already exists for this job
        db.execute(text("update social_publish_jobs set status='published', updated_at=now() where id=:i"), {"i": job_id})
        return
    official = job["channel"] == "official_x"
    # The report may have been rejected or flagged since the job was queued.
    status = db.execute(text("select status from reports where id=:r"), {"r": job["report_id"]}).scalar()
    if status == "rejected" or (not official and status not in ("published", "verified", "action_in_progress", "resolved")):
        db.execute(text("update social_publish_jobs set status='cancelled', updated_at=now() where id=:i"), {"i": job_id})
        return
    acct = _get_account(db, "x_official" if official else "x", None if official else str(job["user_id"]))
    if not acct or not x_provider.configured():
        # counts as an attempt, otherwise the job would be re-queued every minute for ever
        _fail(db, {**job, "attempts": job["attempts"] + 1}, "X account not connected or X app not configured",
              final=job["attempts"] + 1 >= MAX_ATTEMPTS)
        return
    image = db.execute(text("select media_url from report_media where report_id=:r order by created_at limit 1"),
                       {"r": job["report_id"]}).scalar()
    db.execute(text("update social_publish_jobs set status='processing', attempts=attempts+1, updated_at=now() where id=:i"), {"i": job_id})
    db.commit()
    try:
        res = x_provider.XProvider().publish(_fresh_token(db, acct), job["text"], image)
    except UncertainPublish as e:
        db.execute(text("update social_publish_jobs set status='uncertain', last_error=:e, updated_at=now() where id=:i"),
                   {"e": str(e)[:300], "i": job_id})
        return
    except (PublishError, Exception) as e:
        _fail(db, {**job, "attempts": job["attempts"] + 1}, str(e), final=job["attempts"] + 1 >= MAX_ATTEMPTS)
        return
    db.execute(text("update social_publish_jobs set status='published', external_post_id=:p, external_url=:u, updated_at=now() where id=:i"),
               {"p": res.external_id, "u": res.url, "i": job_id})
    db.execute(text("insert into social_posts (job_id, report_id, external_post_id, url) values (:j,:r,:p,:u)"),
               {"j": job_id, "r": job["report_id"], "p": res.external_id, "u": res.url})
    db.execute(text("insert into report_updates (report_id, kind, message, is_official) values (:r,'published',:m,:o)"),
               {"r": job["report_id"], "m": "Published on the official Civic Vigilance X account" if official else "Published to your X account", "o": official})
    owner = db.execute(text("select user_id from reports where id=:r"), {"r": job["report_id"]}).scalar()
    notify.create(db, owner, "published", "Your report was published on X", res.url, job["report_id"])


def _fail(db: Session, job, err: str, final: bool) -> None:
    status = "failed" if final else "pending"
    db.execute(text("update social_publish_jobs set status=:s, last_error=:e, attempts=:a, updated_at=now() where id=:i"),
               {"s": status, "e": err[:300], "a": job["attempts"], "i": job["id"]})
    if final:
        owner = db.execute(text("select user_id from reports where id=:r"), {"r": job["report_id"]}).scalar()
        notify.create(db, owner, "publish_failed", "Publishing failed", "Your report is still saved. You can retry publishing.", job["report_id"])
