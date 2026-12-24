"""Outbox dispatcher. Run standalone: python -m app.workers.dispatcher  (or embedded in the API in dev)."""
import logging
import threading
import time

from sqlalchemy import text

from app.ai.pipeline import run_ai_for_report
from app.core.db import SessionLocal
from app.services import account_service, publishing_service, verification

log = logging.getLogger("worker")
MAX_EVENT_ATTEMPTS = 5


def _handle(db, ev) -> None:
    if ev["event_type"] == "report.submitted":
        run_ai_for_report(db, str(ev["aggregate_id"]))
    elif ev["event_type"] == "publish.job":
        publishing_service.process_job(db, str(ev["aggregate_id"]))
    else:
        log.warning("unknown event %s", ev["event_type"])


def run_once() -> int:
    with SessionLocal() as db:
        ev = db.execute(text("""select * from outbox_events where status = 'pending' and available_at <= now()
              order by available_at for update skip locked limit 1""")).mappings().first()
        if not ev:
            job = db.execute(text("""select id from social_publish_jobs where status = 'pending' and attempts < 5
                  and updated_at < now() - interval '60 seconds' order by updated_at for update skip locked limit 1""")).scalar()
            if job:
                db.execute(text("update social_publish_jobs set updated_at = now() where id = :i"), {"i": job})
                db.execute(text("insert into outbox_events (event_type, aggregate_id, payload) values ('publish.job', :a, '{}'::jsonb)"), {"a": job})
                db.commit()
                return 1
            return 0
        try:
            _handle(db, ev)
            db.execute(text("update outbox_events set status='done' where id=:i"), {"i": ev["id"]})
        except Exception as e:  # noqa: BLE001
            db.rollback()
            log.exception("event failed")
            final = ev["attempts"] + 1 >= MAX_EVENT_ATTEMPTS
            delay = 20 * (2 ** ev["attempts"])  # 20s, 40s, 80s, 160s...
            db.execute(text("update outbox_events set attempts=attempts+1, status=:s, available_at = now() + make_interval(secs => :d) where id=:i"),
                       {"s": "dead" if final else "pending", "d": delay, "i": ev["id"]})
            if ev["event_type"] == "report.submitted" and final:
                db.execute(text("update reports set ai_status='failed', status='ai_failed' where id=:i"), {"i": ev["aggregate_id"]})
                verification.finalize(db, ev["aggregate_id"])   # AI unavailable: a moderator checks it, it is never published unchecked
        db.commit()
        return 1


def loop(stop: threading.Event | None = None) -> None:
    next_purge = time.time() + threading.get_ident() % 600  # spread the hourly clean-up across threads
    while not (stop and stop.is_set()):
        try:
            if time.time() >= next_purge:
                next_purge = time.time() + 3600
                with SessionLocal() as db:
                    account_service.purge_expired_registrations(db)
            if not run_once():
                time.sleep(1)
        except Exception:  # noqa: BLE001
            log.exception("dispatcher error")
            time.sleep(5)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    loop()
