import json
import secrets
from uuid import UUID

from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core import crypto
from app.core.config import settings
from app.core.db import get_db
from app.core.permissions import require_role
from app.core.security import CurrentUser, get_current_user
from app.social import x_provider

router = APIRouter(prefix="/social", tags=["social"])


@router.get("/x/connect")
def connect(official: bool = False, expo_go: bool = False, return_to: str | None = Query(default=None, max_length=300), user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if not x_provider.configured():
        raise HTTPException(503, "X integration is not configured on the server")
    if not settings.token_encryption_key:
        raise HTTPException(503, "Token encryption key is not configured")
    if official:
        require_role("admin")(user, db)
    verifier, challenge = x_provider.new_pkce()
    state = ("o." if official else "u.") + secrets.token_urlsafe(32)
    # The app says where to come back to: its own scheme, or Expo Go (exp://) while testing. Nothing else is accepted.
    back = return_to if return_to and return_to.startswith(("civicvigilance://", "exp://", "exps://")) else None
    if expo_go and not official:
        back = "expogo"   # Expo Go cannot open civicvigilance:// links: show a page and let the app ask for the result instead
    if back:
        verifier = verifier + "|" + back
    db.execute(text("delete from oauth_states where created_at < now() - interval '15 minutes'"))
    db.execute(text("insert into oauth_states (state, user_id, code_verifier) values (:s,:u,:v)"),
               {"s": state, "u": user.id, "v": verifier})
    db.commit()
    return {"url": x_provider.authorize_url(state, challenge), "state": state}


@router.get("/x/callback", include_in_schema=False)
def callback(code: str = Query(""), state: str = Query(""), error: str | None = None, db: Session = Depends(get_db)):
    row = db.execute(text("delete from oauth_states where state = :s and created_at > now() - interval '15 minutes' returning user_id, code_verifier"),
                     {"s": state}).mappings().first()
    db.commit()
    verifier, _, back = (row["code_verifier"] if row else "").partition("|")
    expo_go = back == "expogo"
    base = settings.app_deep_link if expo_go else (back or settings.app_deep_link)

    def page(ok: bool, why: str = "", claim: str = ""):
        # Expo Go only: remember the outcome for the app to collect, and show a plain page to close.
        if row:
            db.execute(text("insert into oauth_states (state, user_id, code_verifier) values (:s,:u,:v) on conflict (state) do nothing"),
                       {"s": ("r." if ok else "e.") + state, "u": row["user_id"], "v": claim if ok else why[:300]})
            db.commit()
        msg = "X is connected. Close this tab and go back to Civic Vigilance." if ok else "X could not be connected. Close this tab and go back to Civic Vigilance."
        return HTMLResponse(f"<html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head>"
                            f"<body style='font-family:sans-serif;text-align:center;padding:48px 24px'><h2>{'Done' if ok else 'Not connected'}</h2><p>{msg}</p></body></html>")

    go = lambda path: RedirectResponse(f"{base}{'' if base.endswith('/') else '/'}{path}")  # noqa: E731
    # A short, secret-free reason goes back to the app so a failed connection can be understood on the phone.
    fail = lambda why: page(False, str(why)) if expo_go else go("x-error?why=" + quote(str(why)[:200]))  # noqa: E731
    if error:
        return fail(f"X returned: {error}")
    if not row:
        return fail("The connection request expired or was already used. Please try again.")
    try:
        tok = x_provider.exchange_code(code, verifier)
        me = x_provider.whoami(tok["access_token"])
    except Exception as e:
        # The reason goes to the server log (never the tokens) so a failed connection can be diagnosed.
        print(f"X connect failed: {type(e).__name__}: {e}", flush=True)
        return fail(f"{type(e).__name__}: {e}")
    account = {"u": str(row["user_id"]), "x": me["id"], "h": me.get("username"), "a": tok["access_token"],
               "r": tok.get("refresh_token"), "e": tok["expires_at"].isoformat()}
    if state.startswith("o."):  # only an admin can start this flow
        _save_account(db, "x_official", account)
        return go("x-connected")
    # Personal accounts are NOT saved here: whoever opened the link could be someone other than the person who
    # started the flow. The app must send this encrypted claim back with its own login to finish.
    claim = crypto.encrypt(json.dumps(account))
    if expo_go:
        return page(True, claim=claim)
    return go(f"x-connected?claim={claim}")


def _save_account(db: Session, provider: str, a: dict) -> None:
    db.execute(text("""insert into social_accounts (user_id, provider, external_user_id, handle, access_token_enc, refresh_token_enc, expires_at)
        values (:u,:p,:x,:h,:a,:r,:e) on conflict (user_id, provider) do update set external_user_id=:x, handle=:h,
          access_token_enc=:a, refresh_token_enc=:r, expires_at=:e"""),
        {**a, "p": provider, "a": crypto.encrypt(a["a"]), "r": crypto.encrypt(a["r"]) if a["r"] else None})
    db.commit()


class Claim(BaseModel):
    claim: str = Field(max_length=8000)


@router.post("/x/confirm", status_code=204)
def confirm(body: Claim, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        account = json.loads(crypto.decrypt(body.claim, max_age=600))
    except Exception:
        raise HTTPException(400, "This X connection link has expired. Please try connecting again.")
    if account["u"] != user.id:
        raise HTTPException(403, "This X connection was started by a different account")
    _save_account(db, "x", account)


@router.get("/x/result")
def result(state: str = Query(max_length=100), user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Expo Go: the app asks here whether the X connection it started has finished."""
    rows = db.execute(text("""delete from oauth_states where state in (:ok, :bad) and user_id = :u
        and created_at > now() - interval '10 minutes' returning state, code_verifier"""),
                      {"ok": "r." + state, "bad": "e." + state, "u": user.id}).mappings().all()
    db.commit()
    for r in rows:
        if r["state"].startswith("e."):
            return {"connected": False, "error": r["code_verifier"]}
        try:
            account = json.loads(crypto.decrypt(r["code_verifier"], max_age=600))
        except Exception:
            return {"connected": False, "error": "The connection expired. Please try again."}
        if account["u"] != user.id:
            raise HTTPException(403, "This X connection was started by a different account")
        _save_account(db, "x", account)
        return {"connected": True}
    return {"connected": False}


@router.get("/accounts")
def accounts(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    # Never returns tokens.
    return list(db.execute(text("select id, provider, handle, created_at from social_accounts where user_id = :u"), {"u": user.id}).mappings().all())


@router.delete("/accounts/{account_id}", status_code=204)
def disconnect(account_id: UUID, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(text("delete from social_accounts where id = :i and user_id = :u"), {"i": account_id, "u": user.id})
    db.commit()
