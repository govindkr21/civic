import json

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ai.provider import fetch_images, get_provider
from app.services import notification_service as notify, verification

SEV_PRIORITY = {"critical": "critical", "high": "high", "medium": "normal", "low": "low"}


def find_duplicate(db: Session, report_id: str, category: str | None, radius_m: int = 100) -> str | None:
    return db.execute(text("""
        select o.id from reports r join reports o on o.id <> r.id
        where r.id = :r and o.created_at > now() - interval '7 days' and o.duplicate_of is null
          and (cast(:c as text) is null or o.category = cast(:c as text)) and ST_DWithin(o.location, r.location, :rad)
        order by o.created_at limit 1"""), {"r": report_id, "c": category, "rad": radius_m}).scalar()


def run_ai_for_report(db: Session, report_id: str) -> None:
    rep = db.execute(text("""select id, user_id, description, category, captured_at,
          ST_Y(location::geometry) lat, ST_X(location::geometry) lon,
          (select row_to_json(l) from report_locations l where l.report_id = r.id) place
          from reports r where id = :i"""), {"i": report_id}).mappings().one()
    urls = db.execute(text("select media_url from report_media where report_id = :i order by created_at limit 3"), {"i": report_id}).scalars().all()
    provider = get_provider()
    imgs = fetch_images(list(urls))
    out = provider.analyze(imgs, rep["description"], rep["category"], rep["lat"], rep["lon"], rep["captured_at"].isoformat(), rep["place"])

    dup = find_duplicate(db, report_id, out.get("category"))
    review = bool(out.get("review_required")) or out.get("civic_relevance") in ("low", "none", "unknown") \
        or out.get("evidence_quality") == "insufficient" or bool(dup)
    reason = out.get("review_reason") or ("Possible duplicate" if dup else None)

    db.execute(text("""insert into ai_verification_results
        (report_id, civic_relevance, evidence_quality, severity, duplicate_flag, review_required, analysis, provider, suggested_tags)
        values (:r, :cr, :eq, :sev, :dup, :rev, cast(:a as jsonb), :p, :tags)"""),
        {"r": report_id, "cr": out.get("civic_relevance"), "eq": out.get("evidence_quality"), "sev": out.get("severity"),
         "dup": bool(dup), "rev": review, "a": json.dumps({**out, "review_reason": reason}), "p": provider.name,
         "tags": out.get("suggested_tags") or []})
    db.execute(text("""update reports set ai_caption = :cap, category = coalesce(:cat, category),
        status = case when status in ('submitted','ai_failed') then 'ai_prepared'
                      when status = 'published' and cast(:rev as boolean) then 'flagged_for_review' else status end, ai_status = 'done', duplicate_of = :dup where id = :i"""),
        {"rev": review, "cap": out.get("caption") or None, "cat": out.get("category"), "dup": dup, "i": report_id})
    db.execute(text("insert into report_updates (report_id, kind, message) values (:r, 'ai_prepared', :m)"),
               {"r": report_id, "m": "AI screening complete" + (" · flagged for review" if review else "")})
    # If the owner already pressed Post, this is the moment their report is checked and goes live, is held, or is refused.
    if verification.finalize(db, report_id) is None:
        notify.create(db, rep["user_id"], "ai_ready", "Your report is ready to review",
                      "AI has prepared a caption and category. Review and choose how to publish.", report_id)
