"""Serves the public website in /web-page (landing and legal pages) and the web account deletion API.

The legal text lives in /web-page. It is a DRAFT that describes what the code does; have it reviewed before publishing."""
import json
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.v1.auth import _limit
from app.core.config import settings
from app.core.db import get_db
from app.services import account_service

router = APIRouter(include_in_schema=False)
WEB_DIR = Path(__file__).resolve().parents[4] / "web-page"
PAGES = ("index", "privacy", "terms", "community-guidelines", "child-safety", "grievance", "delete-account", "help")
ASSETS = ("logo.png", "wordmark.png", "favicon.png")


def _file(path: str):
    def serve():
        return FileResponse(WEB_DIR / path)
    return serve


# The website is optional: when /web-page is not shipped with the backend (it is hosted elsewhere, e.g. Vercel),
# only the delete-account API below is served. Only these files are public: the folder also holds store-listing notes.
if WEB_DIR.is_dir():
    router.add_api_route("/", _file("index.html"))
    for name in PAGES:
        router.add_api_route(f"/{name}", _file(f"{name}.html"))       # short links used by the app and Play Console
        router.add_api_route(f"/{name}.html", _file(f"{name}.html"))  # links between the pages
    for path in ["styles.css", "app.js", *(f"assets/{a}" for a in ASSETS)]:
        router.add_api_route(f"/{path}", _file(path))

    @router.get("/config.js")
    def config_js():
        cfg = {"apiBase": "", "supabaseUrl": settings.supabase_url, "publisherName": settings.publisher_name,
               "publisherAddress": settings.publisher_address, "supportEmail": settings.support_email,
               "grievanceOfficerName": settings.grievance_officer_name,
               "grievanceOfficerEmail": settings.grievance_officer_email, "playStoreUrl": settings.play_store_url}
        return Response(f"window.CV_CONFIG = {json.dumps(cfg)};", media_type="application/javascript")


class DeleteRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=254)  # username or email
    password: str = Field(min_length=1, max_length=72)


@router.post("/api/v1/public/delete-account", status_code=204)
def delete_account(body: DeleteRequest, request: Request, db: Session = Depends(get_db)):
    """Account deletion without the app. Google accounts use DELETE /users/me after signing in on the web."""
    ident = body.identifier.strip().lower()
    _limit(request, "delete-web", 10, 600)
    _limit(request, "delete-web-id", 5, 600, who=ident)
    email = ident
    if "@" not in ident:
        email = db.execute(text("select u.email from auth.users u join profiles p on p.id = u.id where lower(p.username) = :u"), {"u": ident}).scalar()
    r = email and httpx.post(f"{settings.supabase_url}/auth/v1/token?grant_type=password", timeout=20,
                             headers={"apikey": settings.supabase_publishable_key}, json={"email": email, "password": body.password})
    if not r or r.status_code != 200:
        raise HTTPException(401, "Incorrect username/email or password.")
    if not account_service.delete_account(db, r.json()["user"]["id"]):
        raise HTTPException(502, "Could not delete the account right now. Please try again later.")
