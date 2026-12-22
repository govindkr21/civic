import re
import time
from collections import defaultdict, deque

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db

router = APIRouter(prefix="/auth", tags=["auth"])
USERNAME_RE = re.compile(r"^[a-z0-9_.]{3,20}$")
_hits: dict[str, deque] = defaultdict(deque)


def _limit(request: Request, name: str, max_calls: int, per_seconds: int, who: str | None = None) -> None:
    who = who or (request.client.host if request.client else "?")
    key, now = f"{name}:{who}", time.time()
    q = _hits[key]
    while q and q[0] < now - per_seconds:
        q.popleft()
    if len(q) >= max_calls:
        raise HTTPException(429, "Too many attempts. Please wait a few minutes and try again.")
    q.append(now)


def _admin_headers() -> dict:
    return {"apikey": settings.supabase_secret_key, "Authorization": f"Bearer {settings.supabase_secret_key}"}


class Register(BaseModel):
    full_name: str = Field(min_length=1, max_length=60)
    username: str = Field(min_length=3, max_length=20)
    email: EmailStr
    password: str = Field(min_length=6, max_length=72)


class Login(BaseModel):
    identifier: str = Field(min_length=3, max_length=254)  # username or email
    password: str = Field(min_length=1, max_length=72)


@router.get("/username-available")
def username_available(request: Request, u: str = Query(min_length=1, max_length=40), db: Session = Depends(get_db)):
    _limit(request, "username", 60, 60)
    u = u.lower().strip()
    if not USERNAME_RE.match(u):
        return {"available": False, "reason": "Use 3-20 letters, numbers, dots or underscores"}
    taken = db.execute(text("select 1 from profiles where lower(username) = :u"), {"u": u}).scalar()
    return {"available": not taken, "reason": "Username is taken" if taken else None}


@router.post("/register", status_code=201)
def register(body: Register, request: Request, db: Session = Depends(get_db)):
    """Instagram/X-style sign-up: full name, username, email, password. The account is created already
    confirmed (no email is sent). Trade-off: the email address is not verified."""
    _limit(request, "register", 20, 3600)
    username = body.username.lower().strip()
    if not USERNAME_RE.match(username):
        raise HTTPException(422, "Username must be 3-20 characters: letters, numbers, dots or underscores")
    if db.execute(text("select 1 from profiles where lower(username) = :u"), {"u": username}).scalar():
        raise HTTPException(409, "That username is taken. Try another.")
    r = httpx.post(f"{settings.supabase_url}/auth/v1/admin/users", headers=_admin_headers(), timeout=20,
                   json={"email": body.email.lower(), "password": body.password, "email_confirm": True,
                         "user_metadata": {"username": username, "full_name": body.full_name.strip()}})
    if r.status_code in (200, 201):
        return {"ok": True, "username": username}
    msg = ""
    try:
        msg = r.json().get("msg") or r.json().get("message") or ""
    except Exception:
        pass
    if r.status_code == 422 or "already" in msg.lower() or "registered" in msg.lower():
        raise HTTPException(409, "An account with this email already exists. Try logging in.")
    raise HTTPException(400, msg or "Could not create the account")


@router.post("/login")
def login(body: Login, request: Request, db: Session = Depends(get_db)):
    """Log in with username OR email. Username -> email is resolved on the server, so emails are never exposed."""
    _limit(request, "login", 30, 600)
    ident = body.identifier.strip().lower()
    _limit(request, "login-id", 10, 600, who=ident)  # slows password guessing from many addresses
    email = ident
    if "@" not in ident:
        email = db.execute(text("select u.email from auth.users u join profiles p on p.id = u.id where lower(p.username) = :u"), {"u": ident}).scalar()
    bad = HTTPException(401, "Incorrect username/email or password")
    if not email:
        raise bad
    r = httpx.post(f"{settings.supabase_url}/auth/v1/token?grant_type=password",
                   headers={"apikey": settings.supabase_publishable_key}, json={"email": email, "password": body.password}, timeout=20)
    if r.status_code != 200:
        raise bad
    j = r.json()
    return {"access_token": j["access_token"], "refresh_token": j["refresh_token"]}
