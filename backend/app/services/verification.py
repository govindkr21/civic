"""Decides what happens to a report once the AI has looked at it.

A report is never shown on the feed, or posted to the user's X, before this check.
Verified as a civic problem => published. Anything else (not civic, doubtful, AI unavailable) => held for an admin to review."""
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services import notification_service as notify, publishing_service

DRAFT = ("submitted", "ai_prepared", "ai_failed")


def decide(relevance: str | None, review_required: bool, evidence: str | None) -> str:
    if relevance == "none":
        return "flagged_for_review"   # not a civic issue: not posted, and sent to an admin
    if review_required or relevance in ("low", "unknown", None) or evidence == "insufficient":
        return "flagged_for_review"
    return "published"


def finalize(db: Session, report_id) -> str | None:
    """Applies the decision if the owner has already chosen to publish.
    Returns the new status, 'verifying' if the AI has not finished yet, or None if the owner has not asked to publish."""
    rep = db.execute(text("""select r.id, r.user_id, r.status, r.ai_status, pp.civic_feed, pp.personal_x
        from reports r join publishing_preferences pp on pp.report_id = r.id where r.id = :i for update of r"""), {"i": report_id}).mappings().first()
    if not rep or rep["status"] not in DRAFT:
        return None
    ai = db.execute(text("""select civic_relevance, review_required, evidence_quality from ai_verification_results
        where report_id = :r order by created_at desc limit 1"""), {"r": report_id}).mappings().first()
    not_civic = False
    if rep["ai_status"] == "failed" or (ai is None and rep["status"] == "ai_failed"):
        new = "flagged_for_review"
    elif ai is None:
        return "verifying"
    else:
        new = decide(ai["civic_relevance"], bool(ai["review_required"]), ai["evidence_quality"])
        not_civic = ai["civic_relevance"] == "none"

    db.execute(text("update reports set status = :s where id = :i"), {"s": new, "i": report_id})
    if new != "published":
        # Anything the AI did not clear is never sent to the owner's X account, not even after admin approval.
        db.execute(text("update publishing_preferences set personal_x = false, civic_feed = true where report_id = :i"), {"i": report_id})
        rep = {**rep, "personal_x": False}
    if new == "published":
        msg = "Verified as a civic problem and published to the Civic Vigilance feed" if rep["civic_feed"] else "Verified as a civic problem"
        title, body = "Your report is live", "It was verified as a civic problem and is now visible to people nearby."
    elif not_civic:
        msg = "Not posted: the AI did not recognise a civic problem. Sent to an admin to review"
        title, body = "Not posted yet", "The AI did not recognise a civic problem here, so it was not posted. An admin will review it."
    else:
        msg = "Held for an admin to check before it appears publicly"
        title, body = "Your report is being reviewed", "An admin will check it before it appears on the feed or your X account."
    db.execute(text("insert into report_updates (report_id, kind, message) values (:r, :k, :m)"), {"r": report_id, "k": new, "m": msg})
    notify.create(db, rep["user_id"], "ai_ready", title, body, report_id)
    if new == "published" and rep["personal_x"]:
        publishing_service.enqueue_job(db, report_id, "personal_x", rep["user_id"], None, publishing_service.compose_text(db, report_id, False))
    return new
