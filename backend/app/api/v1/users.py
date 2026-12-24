from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import CurrentUser, get_current_user
from app.services import account_service

router = APIRouter(prefix="/users", tags=["users"])


class ProfileUpdate(BaseModel):
    display_name: str | None = Field(default=None, max_length=60)
    username: str | None = Field(default=None, min_length=3, max_length=20)
    notify_status: bool | None = None
    notify_official: bool | None = None
    avatar_url: str | None = Field(default=None, max_length=500, pattern=r"^https://")
    phone: str | None = Field(default=None, max_length=20, pattern=r"^\+?[0-9 ()-]{6,20}$")


def _ensure_profile(db: Session, user: CurrentUser) -> dict:
    db.execute(
        text("insert into profiles (id, display_name) values (:i, :n) on conflict (id) do nothing"),
        {"i": user.id, "n": (user.email or "").split("@")[0] or None},
    )
    db.commit()
    row = db.execute(
        text("select id, public_id, display_name, username, avatar_url, phone, role, notify_status, notify_official, created_at from profiles where id = :i"),
        {"i": user.id},
    ).mappings().one()
    return {**row, "email": user.email}


@router.get("/me")
def me(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return _ensure_profile(db, user)


@router.get("/me/stats")
def my_stats(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """The numbers shown at the top of the profile."""
    return dict(db.execute(text("""select
        (select count(*) from reports where user_id = :u) as reports,
        (select count(*) from report_reposts where user_id = :u) as reposts,
        (select count(*) from saved_reports where user_id = :u) as saved,
        (select count(*) from report_votes v join reports r on r.id = v.report_id where r.user_id = :u and v.value = 1) as upvotes"""),
        {"u": user.id}).mappings().one())


@router.patch("/me")
def update_me(body: ProfileUpdate, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _ensure_profile(db, user)
    uname = body.username.lower().strip() if body.username else None
    if uname:
        from app.api.v1.auth import USERNAME_RE
        if not USERNAME_RE.match(uname):
            raise HTTPException(422, "Username must be 3-20 characters: letters, numbers, dots or underscores")
        if db.execute(text("select 1 from profiles where lower(username) = :u and id <> :i"), {"u": uname, "i": user.id}).scalar():
            raise HTTPException(409, "That username is taken. Try another.")
    db.execute(
        text("update profiles set display_name = coalesce(:n, display_name), avatar_url = coalesce(:a, avatar_url), phone = coalesce(:ph, phone), username = coalesce(:u, username), "
             "notify_status = coalesce(:ns, notify_status), notify_official = coalesce(:no, notify_official) where id = :i"),
        {"n": body.display_name, "a": body.avatar_url, "ph": body.phone, "u": uname, "ns": body.notify_status, "no": body.notify_official, "i": user.id},
    )
    db.commit()
    return _ensure_profile(db, user)


@router.delete("/me", status_code=204)
def delete_me(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if not account_service.delete_account(db, user.id):
        raise HTTPException(502, "Could not delete the account right now")
