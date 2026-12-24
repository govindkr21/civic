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
  (select media_url from report_media m where m.report_id = r.id order by m.created_at limit 1) as media_url,
  (select count(*) from report_votes v where v.report_id = r.id and v.value = 1) as upvotes,
  (select count(*) from report_votes v where v.report_id = r.id and v.value = -1) as downvotes,
  (select count(*) from report_reposts rp where rp.report_id = r.id) as repost_count,
  coalesce((select v.value from report_votes v where v.report_id = r.id and v.user_id = :u), 0) as my_vote,
  exists(select 1 from report_reposts rp where rp.report_id = r.id and rp.user_id = :u) as my_repost,
  (r.user_id = :u) as mine
"""
# Priority = AI severity (critical 9, high 6, medium 3, low 0) + net upvotes + reposts.
# Red: 6 or more. Orange: 3 to 5. Green: below 3. Upvotes raise it, downvotes lower it.
PRIO = """(case coalesce((select a.severity from ai_verification_results a where a.report_id = r.id order by a.created_at desc limit 1), 'low')
    when 'critical' then 9 when 'high' then 6 when 'medium' then 3 else 0 end
  + coalesce((select sum(v.value) from report_votes v where v.report_id = r.id), 0)
  + (select count(*) from report_reposts rp where rp.report_id = r.id))"""
LEVEL = "case when {p} >= 6 then 'red' when {p} >= 3 then 'orange' else 'green' end"
PUBLIC_COLS += f",\n  {PRIO} as priority_score"
FEED_FROM = """from reports r join profiles p on p.id = r.user_id
  left join publishing_preferences pp on pp.report_id = r.id"""
FEED_WHERE = f"r.status in {PUBLIC_STATUSES} and coalesce(pp.civic_feed, true) and not r.hidden_by_owner"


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
        {LEVEL.format(p=PRIO)} as level,
        coalesce(r.edited_caption, r.ai_caption, r.description) as caption, r.status
        {FEED_FROM} where {FEED_WHERE} and {VIEWER_FILTER}
          and r.location && ST_MakeEnvelope(:x1,:y1,:x2,:y2,4326)::geography
        order by r.created_at desc limit 500"""), {"x1": min_lon, "y1": min_lat, "x2": max_lon, "y2": max_lat, "u": user.id}).mappings().all())


@router.get("/analytics")
def analytics(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
              radius_m: int = Query(50000, ge=500, le=50000), all_: bool = Query(False, alias="all"),
              db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Number of public problems raised around a point, by priority colour. all=true counts every problem everywhere."""
    geo = "" if all_ else "and ST_DWithin(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography, :rad)"
    rows = db.execute(text(f"""select lvl, count(*) from (
          select {LEVEL.format(p=PRIO)} as lvl {FEED_FROM} where {FEED_WHERE} and {VIEWER_FILTER} {geo}) x group by lvl"""),
        {"lat": lat, "lon": lon, "rad": radius_m, "u": user.id}).all()
    n = {k: 0 for k in ("red", "orange", "green")}
    for lvl, c in rows:
        n[lvl] = c
    return {**n, "total": sum(n.values()), "radius_m": None if all_ else radius_m, "all": all_}


@router.get("/suggested")
def suggested(lat: float | None = Query(default=None, ge=-90, le=90), lon: float | None = Query(default=None, ge=-180, le=180),
              limit_: int = Query(20, alias="limit", ge=1, le=50), db: Session = Depends(get_db),
              user: CurrentUser = Depends(get_current_user)):
    """Problems worth looking at: the highest priority from the last 30 days, near the user when a location is given."""
    geo = "and ST_DWithin(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography, 50000)" if lat is not None and lon is not None else ""
    return list(db.execute(text(f"""select {PUBLIC_COLS} {FEED_FROM}
        where {FEED_WHERE} and {VIEWER_FILTER} and r.created_at > now() - interval '30 days' {geo}
        order by priority_score desc, r.created_at desc limit :l"""),
        {"lat": lat, "lon": lon, "l": limit_, "u": user.id}).mappings().all())


@router.get("/search")
def search(q: str = Query(min_length=2, max_length=80), lat: float | None = Query(default=None, ge=-90, le=90), lon: float | None = Query(default=None, ge=-180, le=180),
           limit_: int = Query(30, alias="limit", ge=1, le=50), db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    """Finds problems anywhere by words in the caption, category, report number, area, city, district or state.
    When the phone's location is given, nearer problems come first."""
    term = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    if len(term) < 2:
        return []
    order = (f"ST_Distance(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography) / 5000 - least({PRIO}, 12), r.created_at desc"
             if lat is not None and lon is not None else "priority_score desc, r.created_at desc")
    return list(db.execute(text(f"""select {PUBLIC_COLS} {FEED_FROM} left join report_locations rl on rl.report_id = r.id
        where {FEED_WHERE} and {VIEWER_FILTER} and (
              coalesce(r.edited_caption, r.ai_caption, r.description, '') ilike :p escape '\\'
           or coalesce(r.category, '') ilike :p escape '\\' or r.report_number ilike :p escape '\\'
           or coalesce(rl.city, '') ilike :p escape '\\' or coalesce(rl.district, '') ilike :p escape '\\'
           or coalesce(rl.ward, '') ilike :p escape '\\' or coalesce(rl.state, '') ilike :p escape '\\')
        order by {order} limit :l"""),
        {"p": f"%{term}%", "l": limit_, "u": user.id, "lat": lat, "lon": lon}).mappings().all())


@router.get("/reposts")
def my_reposts(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text(f"""select {PUBLIC_COLS} from report_reposts x join reports r on r.id = x.report_id
        join profiles p on p.id = r.user_id left join publishing_preferences pp on pp.report_id = r.id
        where x.user_id = :u and {FEED_WHERE} and {VIEWER_FILTER} order by x.created_at desc limit 100"""), {"u": user.id}).mappings().all())


@router.get("/mine")
def my_reports(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text(f"""select {PUBLIC_COLS}, r.identity_mode, r.ai_status, r.hidden_by_owner,
          (select string_agg(j.channel || ':' || j.status, ',') from social_publish_jobs j where j.report_id = r.id) as publishing,
          (select j.external_url from social_publish_jobs j where j.report_id = r.id and j.channel = 'personal_x' limit 1) as my_x_url,
          (select j.status from social_publish_jobs j where j.report_id = r.id and j.channel = 'personal_x' limit 1) as my_x_status,
          (select q.status from official_publish_requests q where q.report_id = r.id order by q.created_at desc limit 1) as official_status,
          (select j.external_url from social_publish_jobs j where j.report_id = r.id and j.channel = 'official_x' limit 1) as official_url,
          coalesce((select pp.official_x_requested from publishing_preferences pp where pp.report_id = r.id), false) as official_requested,
          coalesce((select pp.civic_feed from publishing_preferences pp where pp.report_id = r.id), true) as civic_feed_pref,
          exists(select 1 from publishing_preferences pp where pp.report_id = r.id) as post_requested
        from reports r join profiles p on p.id = r.user_id where r.user_id = :u order by r.created_at desc limit 100"""),
        {"u": user.id}).mappings().all())


@router.get("/saved")
def saved(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text(f"""select {PUBLIC_COLS} from saved_reports s join reports r on r.id = s.report_id
        join profiles p on p.id = r.user_id left join publishing_preferences pp on pp.report_id = r.id
        where s.user_id = :u and {FEED_WHERE} and {VIEWER_FILTER} order by s.created_at desc"""), {"u": user.id}).mappings().all())


class IdentityIn(BaseModel):
    identity_mode: Literal["anonymous", "public"]


@router.patch("/{report_id}/identity")
def change_identity(report_id: str, body: IdentityIn, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    """The owner can show their name on a report they posted anonymously, or go back to anonymous."""
    r = _owned(db, report_id, user)
    db.execute(text("update reports set identity_mode = :m where id = :i"), {"m": body.identity_mode, "i": r["id"]})
    db.commit()
    return {"identity_mode": body.identity_mode}


@router.post("/{report_id}/hide")
def hide_report(report_id: str, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    """Takes the report off the feed, map and search. Only its owner still sees it, and can show it again."""
    r = _owned(db, report_id, user)
    db.execute(text("update reports set hidden_by_owner = true where id = :i"), {"i": r["id"]})
    db.commit()
    return {"hidden": True}


@router.post("/{report_id}/unhide")
def unhide_report(report_id: str, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    r = _owned(db, report_id, user)
    db.execute(text("update reports set hidden_by_owner = false where id = :i"), {"i": r["id"]})
    db.commit()
    return {"hidden": False}


class AlertIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    radius_m: int = Field(250, ge=50, le=1000)


# POST with a body, not GET with a query string, so the position never appears in web-server access logs.
@router.post("/alerts", dependencies=[Depends(limit("alerts", 120, 3600))])
def nearby_alerts(body: AlertIn, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    lat, lon, radius_m = body.lat, body.lon, body.radius_m
    """Open problems right where the user is standing (someone else's, not yet answered by this user). Position is not stored."""
    return list(db.execute(text(f"""select {PUBLIC_COLS},
          ST_Distance(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography) as distance_m
        {FEED_FROM} where {FEED_WHERE} and {VIEWER_FILTER} and r.user_id <> :u and r.status <> 'resolved'
          and r.created_at > now() - interval '30 days'
          and ST_DWithin(r.location, ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography, :rad)
          and not exists(select 1 from report_feedback f where f.report_id = r.id and f.user_id = :u)
        order by distance_m limit 3"""), {"lat": lat, "lon": lon, "rad": radius_m, "u": user.id}).mappings().all())


class FeedbackIn(BaseModel):
    value: Literal["still_there", "solved"]


@router.post("/{report_id}/feedback", dependencies=[Depends(limit("feedback", 100, 3600))])
def give_feedback(report_id: str, body: FeedbackIn, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    """\"Is it still a problem?\" Someone standing there says it is still there, or that it was solved."""
    rid = _visible(db, report_id, user.id)
    db.execute(text("""insert into report_feedback (report_id, user_id, value) values (:r, :u, :v)
        on conflict (report_id, user_id) do update set value = :v, created_at = now()"""), {"r": rid, "u": user.id, "v": body.value})
    db.commit()
    return _feedback_counts(db, rid)


def _feedback_counts(db: Session, rid) -> dict:
    return dict(db.execute(text("""select count(*) filter (where value = 'solved') as solved, count(*) filter (where value = 'still_there') as still_there
        from report_feedback where report_id = :r"""), {"r": rid}).mappings().one())


class VoteIn(BaseModel):
    value: Literal[-1, 0, 1]


def _engagement(db: Session, rid, user_id: str) -> dict:
    return dict(db.execute(text("""select
        (select count(*) from report_votes where report_id = :r and value = 1) as upvotes,
        (select count(*) from report_votes where report_id = :r and value = -1) as downvotes,
        (select count(*) from report_reposts where report_id = :r) as repost_count,
        coalesce((select value from report_votes where report_id = :r and user_id = :u), 0) as my_vote,
        exists(select 1 from report_reposts where report_id = :r and user_id = :u) as my_repost"""),
        {"r": rid, "u": user_id}).mappings().one())


def _engageable(db: Session, report_number: str, user_id: str):
    """A report the user may see (their own included): returns its id."""
    row = db.execute(text(f"""select r.id, r.user_id from reports r left join publishing_preferences pp on pp.report_id = r.id
        where r.report_number = :n and {FEED_WHERE} and {VIEWER_FILTER}"""), {"n": report_number, "u": user_id}).mappings().first()
    if not row:
        raise HTTPException(404, "Report not found")
    return row["id"]


@router.post("/{report_id}/vote", dependencies=[Depends(limit("vote", 200, 3600))])
def vote(report_id: str, body: VoteIn, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    rid = _engageable(db, report_id, user.id)
    if body.value == 0:
        db.execute(text("delete from report_votes where report_id = :r and user_id = :u"), {"r": rid, "u": user.id})
    else:
        db.execute(text("""insert into report_votes (report_id, user_id, value) values (:r, :u, :v)
            on conflict (report_id, user_id) do update set value = :v, created_at = now()"""), {"r": rid, "u": user.id, "v": body.value})
    db.commit()
    return _engagement(db, rid, user.id)


@router.post("/{report_id}/repost", dependencies=[Depends(limit("repost", 100, 3600))])
def repost(report_id: str, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    rid = _engageable(db, report_id, user.id)
    db.execute(text("insert into report_reposts (report_id, user_id) values (:r, :u) on conflict do nothing"), {"r": rid, "u": user.id})
    db.commit()
    return _engagement(db, rid, user.id)


@router.delete("/{report_id}/repost")
def unrepost(report_id: str, user: CurrentUser = Depends(active_user), db: Session = Depends(get_db)):
    rid = _visible(db, report_id, user.id)
    db.execute(text("delete from report_reposts where report_id = :r and user_id = :u"), {"r": rid, "u": user.id})
    db.commit()
    return _engagement(db, rid, user.id)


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
    extra: dict = {"feedback": _feedback_counts(db, row["id"])}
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
