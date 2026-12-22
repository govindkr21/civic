import json
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.permissions import active_user
from app.core.ratelimit import limit
from app.core.security import CurrentUser, get_current_user
from app.services import authority_service, media_service

router = APIRouter(prefix="/reports", tags=["reports"])
PUBLIC_STATUSES = "('published','verified','action_in_progress','resolved')"
# Text can only change before a report goes public; afterwards it would skip screening and moderation.
DRAFT_STATUSES = ("submitted", "ai_prepared", "ai_failed")


class Location(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_meters: float | None = Field(default=None, ge=0)


class MediaIn(BaseModel):
    url: str
    type: Literal["image"] = "image"  # uploads are images only


class Place(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    street: str | None = Field(default=None, max_length=200)
    city: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    region: str | None = Field(default=None, max_length=100)


class ReportCreate(BaseModel):
    place: Place | None = None
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=50)
    identity_mode: Literal["anonymous", "public"] = "anonymous"
    location: Location
    captured_at: datetime
    media: list[MediaIn] = Field(min_length=1, max_length=5)


class ReportEdit(BaseModel):
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=50)


class CaptionEdit(BaseModel):
    caption: str = Field(min_length=1, max_length=280)


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


# Public projection: never exposes user_id; anonymous reports get a random per-report alias.
PUBLIC_COLS = """
  r.id, r.report_number, r.category, coalesce(r.edited_caption, r.ai_caption, r.description) as caption,
  r.status, r.captured_at, r.created_at,
  round(ST_Y(r.location::geometry)::numeric, 3)::float as latitude, round(ST_X(r.location::geometry)::numeric, 3)::float as longitude,
  case when r.identity_mode = 'public' then coalesce(p.display_name, 'Citizen')
       else 'Citizen_' || lpad((('x' || substr(md5(r.id::text), 1, 6))::bit(24)::int % 10000)::text, 4, '0') end as author_name,
  (select a.severity from ai_verification_results a where a.report_id = r.id order by a.created_at desc limit 1) as severity,
  (select a.review_required from ai_verification_results a where a.report_id = r.id order by a.created_at desc limit 1) as review_required,
  (select count(*) from comments c where c.report_id = r.id and not c.hidden) as comment_count,
  (select media_url from report_media m where m.report_id = r.id order by m.created_at limit 1) as media_url
"""
FEED_FROM = """from reports r join profiles p on p.id = r.user_id
  left join publishing_preferences pp on pp.report_id = r.id"""
FEED_WHERE = f"r.status in {PUBLIC_STATUSES} and coalesce(pp.civic_feed, true)"


# What this viewer (:u) has reported or blocked. Blocking never applies to anonymous reports (see safety.py).
VIEWER_FILTER = """not exists(select 1 from content_flags f where f.reporter_id = :u and f.report_id = r.id and f.comment_id is null)
  and not (r.identity_mode = 'public' and exists(select 1 from blocked_users b where b.blocker_id = :u and b.blocked_id = r.user_id))"""


def _owned(db: Session, report_number: str, user: CurrentUser) -> dict:
    row = db.execute(text("select id, user_id, status, identity_mode from reports where report_number = :n"),
                     {"n": report_number}).mappings().first()
    if not row or str(row["user_id"]) != user.id:
        raise HTTPException(404, "Report not found")
    return dict(row)


@router.post("", status_code=201, dependencies=[Depends(limit("report", 15, 3600))])
def create_report(body: ReportCreate, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db),
                  idempotency_key: str | None = Header(default=None)):
    now = datetime.now(timezone.utc)
    captured = body.captured_at if body.captured_at.tzinfo else body.captured_at.replace(tzinfo=timezone.utc)
    if captured > now + timedelta(minutes=5):
        raise HTTPException(422, "captured_at is in the future")
    if captured < now - timedelta(days=2):
        raise HTTPException(422, "Evidence is too old to report")
    for m in body.media:
        if not media_service.is_trusted_media_url(m.url):
            raise HTTPException(422, "Media must be uploaded through the Civic Vigilance upload endpoint")
        if db.execute(text("""select 1 from report_media m join reports r on r.id = m.report_id
                              where m.media_url = :u and r.user_id <> :me"""), {"u": m.url, "me": user.id}).scalar():
            raise HTTPException(422, "That photo belongs to another report. Please take your own.")

    db.execute(text("insert into profiles (id) values (:i) on conflict (id) do nothing"), {"i": user.id})
    scoped_key = f"{user.id}:{idempotency_key}" if idempotency_key else None
    if scoped_key:
        existing = db.execute(text("select report_number, status from reports where idempotency_key = :k"),
                              {"k": scoped_key}).mappings().first()
        if existing:
            return {"report_id": existing["report_number"], "status": existing["status"], "ai_processing": "queued"}
    row = db.execute(text("""
        insert into reports (user_id, category, description, identity_mode, location, gps_accuracy_m, captured_at, idempotency_key)
        values (:u, :c, :d, :im, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography, :acc, :cap, :k)
        returning id, report_number, status"""),
        {"u": user.id, "c": body.category, "d": body.description, "im": body.identity_mode,
         "lon": body.location.longitude, "lat": body.location.latitude, "acc": body.location.accuracy_meters,
         "cap": captured, "k": scoped_key}).mappings().one()
    for m in body.media:
        db.execute(text("insert into report_media (report_id, media_url, media_type) values (:r, :u, :t)"),
                   {"r": row["id"], "u": m.url, "t": m.type})
    if body.place:
        db.execute(text("""insert into report_locations (report_id, city, district, ward, state)
            values (:r, :c, :d, :w, :s)"""), {"r": row["id"], "c": body.place.city, "d": body.place.district,
                                              "w": body.place.street or body.place.name, "s": body.place.region})
    db.execute(text("insert into report_updates (report_id, kind, message) values (:r,'submitted','Report received')"), {"r": row["id"]})
    db.execute(text("insert into outbox_events (event_type, aggregate_id, payload) values ('report.submitted', :a, cast(:p as jsonb))"),
               {"a": row["id"], "p": json.dumps({"report_id": str(row["id"])})})
    db.commit()
    return {"report_id": row["report_number"], "status": row["status"], "ai_processing": "queued",
            "message": "Your report has been received."}


@router.get("")
def list_reports(limit_: int = Query(20, alias="limit", ge=1, le=50), before: datetime | None = None,
                 db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return list(db.execute(text(f"""select {PUBLIC_COLS} {FEED_FROM}
        where {FEED_WHERE} and {VIEWER_FILTER} and (cast(:b as timestamptz) is null or r.created_at < :b)
        order by r.created_at desc limit :l"""), {"b": before, "l": limit_, "u": user.id}).mappings().all())


@router.get("/nearby")
def nearby(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
           radius_m: int = Query(5000, ge=100, le=50000), limit_: int = Query(30, alias="limit", ge=1, le=100),
           db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    return list(db.execute(text(f"""select {PUBLIC_COLS},
          ST_Distance(ST_SetSRID(ST_MakePoint(round(ST_X(r.location::geometry)::numeric, 3), round(ST_Y(r.location::geometry)::numeric, 3)),4326)::geography, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography) as distance_m
        {FEED_FROM} where {FEED_WHERE} and {VIEWER_FILTER}
          and ST_DWithin(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography, :rad)
        order by distance_m limit :l"""), {"lat": lat, "lon": lon, "rad": radius_m, "l": limit_, "u": user.id}).mappings().all())


@router.get("/map")
def map_markers(min_lat: float, min_lon: float, max_lat: float, max_lon: float, db: Session = Depends(get_db),
                user: CurrentUser = Depends(get_current_user)):
    """Markers for the Explore map. Public coordinates are rounded (~110 m) to avoid exposing exact addresses."""
    return list(db.execute(text(f"""select r.report_number, r.category, round(ST_Y(r.location::geometry)::numeric, 3) as latitude,
        round(ST_X(r.location::geometry)::numeric, 3) as longitude,
        (select a.severity from ai_verification_results a where a.report_id = r.id order by a.created_at desc limit 1) as severity,
        coalesce(r.edited_caption, r.ai_caption, r.description) as caption, r.status
        {FEED_FROM} where {FEED_WHERE} and {VIEWER_FILTER}
          and r.location && ST_MakeEnvelope(:x1,:y1,:x2,:y2,4326)::geography
        order by r.created_at desc limit 300"""), {"x1": min_lon, "y1": min_lat, "x2": max_lon, "y2": max_lat, "u": user.id}).mappings().all())


@router.get("/analytics")
def analytics(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
              radius_m: int = Query(50000, ge=1000, le=50000), db: Session = Depends(get_db),
              user: CurrentUser = Depends(get_current_user)):
    """Counts of public issues around a point, grouped red (critical/high), orange (medium) and green (low/unrated)."""
    rows = db.execute(text(f"""select coalesce((select a.severity from ai_verification_results a where a.report_id = r.id
              order by a.created_at desc limit 1), 'low') as sev, count(*) n
        {FEED_FROM} where {FEED_WHERE} and {VIEWER_FILTER}
          and ST_DWithin(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography, :rad) group by 1"""),
        {"lat": lat, "lon": lon, "rad": radius_m, "u": user.id}).all()
    n = {k: 0 for k in ("red", "orange", "green")}
    for sev, c in rows:
        n["red" if sev in ("critical", "high") else "orange" if sev == "medium" else "green"] += c
    return {**n, "total": sum(n.values()), "radius_m": radius_m}


@router.get("/mine")
def my_reports(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text(f"""select {PUBLIC_COLS}, r.identity_mode, r.ai_status,
          (select string_agg(j.channel || ':' || j.status, ',') from social_publish_jobs j where j.report_id = r.id) as publishing,
          (select j.external_url from social_publish_jobs j where j.report_id = r.id and j.channel = 'personal_x' limit 1) as my_x_url,
          (select j.status from social_publish_jobs j where j.report_id = r.id and j.channel = 'personal_x' limit 1) as my_x_status,
          (select q.status from official_publish_requests q where q.report_id = r.id order by q.created_at desc limit 1) as official_status,
          (select j.external_url from social_publish_jobs j where j.report_id = r.id and j.channel = 'official_x' limit 1) as official_url,
          coalesce((select pp.official_x_requested from publishing_preferences pp where pp.report_id = r.id), false) as official_requested,
          coalesce((select pp.civic_feed from publishing_preferences pp where pp.report_id = r.id), true) as civic_feed_pref
        from reports r join profiles p on p.id = r.user_id where r.user_id = :u order by r.created_at desc limit 100"""),
        {"u": user.id}).mappings().all())


@router.get("/saved")
def saved(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text(f"""select {PUBLIC_COLS} from saved_reports s join reports r on r.id = s.report_id
        join profiles p on p.id = r.user_id left join publishing_preferences pp on pp.report_id = r.id
        where s.user_id = :u and {FEED_WHERE} and {VIEWER_FILTER} order by s.created_at desc"""), {"u": user.id}).mappings().all())


@router.get("/{report_id}")
def get_report(report_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    row = db.execute(text(f"""select {PUBLIC_COLS}, r.user_id = :u as is_mine, (r.identity_mode = 'public' and r.user_id <> :u) as can_block,
          exists(select 1 from saved_reports s where s.report_id = r.id and s.user_id = :u) as saved
        {FEED_FROM} where r.report_number = :n and (({FEED_WHERE} and {VIEWER_FILTER}) or r.user_id = :u)"""),
        {"n": report_id, "u": user.id}).mappings().first()
    if not row:
        raise HTTPException(404, "Report not found")
    media = db.execute(text("select media_url as url, media_type as type from report_media where report_id = :r order by created_at"),
                       {"r": row["id"]}).mappings().all()
    extra: dict = {}
    if row["is_mine"]:
        extra["publishing"] = list(db.execute(text("""select j.channel, j.status, j.external_url from social_publish_jobs j
            where j.report_id = :r"""), {"r": row["id"]}).mappings().all())
        extra["official_request"] = db.execute(text("select status, priority, review_reason from official_publish_requests where report_id = :r order by created_at desc limit 1"),
                                               {"r": row["id"]}).mappings().first()
    extra["authorities"] = [{"name": a["name"], "department": a["department"], "handle": a["x_handle"]}
                            for a in authority_service.discover(db, row["id"])]
    return {**row, "media": list(media), **extra}


def _visible(db: Session, report_number: str, user_id: str):
    rid = db.execute(text(f"""select r.id from reports r left join publishing_preferences pp on pp.report_id = r.id
        where r.report_number = :n and (({FEED_WHERE} and {VIEWER_FILTER}) or r.user_id = :u)"""), {"n": report_number, "u": user_id}).scalar()
    if not rid:
        raise HTTPException(404, "Report not found")
    return rid


@router.get("/{report_id}/timeline")
def timeline(report_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    rid = _visible(db, report_id, user.id)
    return list(db.execute(text("""select kind, message, is_official, created_at from report_updates
        where report_id = :r order by created_at"""), {"r": rid}).mappings().all())


@router.patch("/{report_id}")
def edit_report(report_id: str, body: ReportEdit, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    r = _owned(db, report_id, user)
    if r["status"] not in DRAFT_STATUSES:
        raise HTTPException(409, "This report has already been submitted for publishing and can no longer be edited")
    db.execute(text("update reports set description = coalesce(:d, description), category = coalesce(:c, category) where id = :i"),
               {"d": body.description, "c": body.category, "i": r["id"]})
    db.commit()
    return {"ok": True}


@router.delete("/{report_id}", status_code=204)
def delete_report(report_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    r = _owned(db, report_id, user)
    urls = db.execute(text("select media_url from report_media where report_id = :i"), {"i": r["id"]}).scalars().all()
    db.execute(text("update reports set duplicate_of = null where duplicate_of = :i"), {"i": r["id"]})
    db.execute(text("update social_publish_jobs set status='cancelled' where report_id = :i and status in ('pending','uncertain')"), {"i": r["id"]})
    db.execute(text("delete from reports where id = :i"), {"i": r["id"]})
    db.commit()
    media_service.delete_media(urls, user.id)


@router.get("/{report_id}/ai-result")
def ai_result(report_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    r = _owned(db, report_id, user)
    res = db.execute(text("""select civic_relevance, evidence_quality, severity, duplicate_flag, review_required, analysis, provider, created_at
        from ai_verification_results where report_id = :i order by created_at desc limit 1"""), {"i": r["id"]}).mappings().first()
    rep = db.execute(text("select ai_status, ai_caption, edited_caption, category from reports where id = :i"), {"i": r["id"]}).mappings().one()
    auth = authority_service.discover(db, r["id"])
    return {"ai_status": rep["ai_status"], "caption": rep["edited_caption"] or rep["ai_caption"], "category": rep["category"],
            "result": res, "authorities": [{"name": a["name"], "department": a["department"], "handle": a["x_handle"]} for a in auth]}


@router.patch("/{report_id}/caption")
def edit_caption(report_id: str, body: CaptionEdit, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    r = _owned(db, report_id, user)
    if r["status"] not in DRAFT_STATUSES:
        raise HTTPException(409, "This report has already been submitted for publishing and can no longer be edited")
    db.execute(text("update reports set edited_caption = :c where id = :i"), {"c": body.caption, "i": r["id"]})
    db.commit()
    return {"caption": body.caption}


@router.post("/{report_id}/comments", status_code=201, dependencies=[Depends(limit("comment", 30, 3600))])
def add_comment(report_id: str, body: CommentIn, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    rid = db.execute(text(f"""select r.id from reports r left join publishing_preferences pp on pp.report_id = r.id
        where r.report_number = :n and {FEED_WHERE}"""), {"n": report_id}).scalar()
    if not rid:
        raise HTTPException(404, "Report not found")
    db.execute(text("insert into comments (report_id, user_id, body) values (:r,:u,:b)"), {"r": rid, "u": user.id, "b": body.body})
    db.commit()
    return {"ok": True}


@router.get("/{report_id}/comments")
def comments(report_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    rid = _visible(db, report_id, user.id)
    # The author of an anonymous report stays anonymous when replying on it.
    return list(db.execute(text("""select c.id, c.body, c.created_at,
          case when r.identity_mode = 'anonymous' and c.user_id = r.user_id then 'Reporter (anonymous)'
               else coalesce(p.display_name, 'Citizen') end as author,
          c.user_id = :u as is_mine,
          c.user_id <> :u and not (r.identity_mode = 'anonymous' and c.user_id = r.user_id) as can_block,
          p.role in ('reviewer','admin') as is_official
        from comments c join reports r on r.id = c.report_id join profiles p on p.id = c.user_id
        where r.id = :r and not c.hidden
          and not exists(select 1 from content_flags f where f.reporter_id = :u and f.comment_id = c.id)
          and not (not (r.identity_mode = 'anonymous' and c.user_id = r.user_id)
                   and exists(select 1 from blocked_users b where b.blocker_id = :u and b.blocked_id = c.user_id))
        order by c.created_at"""), {"r": rid, "u": user.id}).mappings().all())


@router.post("/{report_id}/save", status_code=204)
def save_report(report_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _visible(db, report_id, user.id)
    db.execute(text("""insert into saved_reports (user_id, report_id) select :u, id from reports where report_number = :n
        on conflict do nothing"""), {"u": user.id, "n": report_id})
    db.commit()


@router.delete("/{report_id}/save", status_code=204)
def unsave_report(report_id: str, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(text("delete from saved_reports where user_id = :u and report_id = (select id from reports where report_number = :n)"),
               {"u": user.id, "n": report_id})
    db.commit()
