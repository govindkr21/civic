import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx

from app.core.config import settings
from app.social.base import PostResult, PublishError, UncertainPublish

AUTH_URL = "https://x.com/i/oauth2/authorize"
TOKEN_URL = "https://api.x.com/2/oauth2/token"
API = "https://api.x.com/2"
SCOPES = "tweet.read tweet.write users.read media.write offline.access"


def configured() -> bool:
    return bool(settings.x_client_id and settings.x_redirect_uri)


def new_pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def authorize_url(state: str, challenge: str) -> str:
    q = {"response_type": "code", "client_id": settings.x_client_id, "redirect_uri": settings.x_redirect_uri,
         "scope": SCOPES, "state": state, "code_challenge": challenge, "code_challenge_method": "S256"}
    return f"{AUTH_URL}?{urlencode(q)}"


def _token_request(data: dict) -> dict:
    auth = (settings.x_client_id, settings.x_client_secret) if settings.x_client_secret else None
    r = httpx.post(TOKEN_URL, data={**data, "client_id": settings.x_client_id}, auth=auth, timeout=20)
    if r.status_code != 200:
        raise PublishError(f"X refused the login code (HTTP {r.status_code}): {r.text[:160]}")
    j = r.json()
    j["expires_at"] = datetime.now(timezone.utc) + timedelta(seconds=int(j.get("expires_in", 7200)))
    return j


def exchange_code(code: str, verifier: str) -> dict:
    return _token_request({"grant_type": "authorization_code", "code": code,
                           "redirect_uri": settings.x_redirect_uri, "code_verifier": verifier})


def refresh(refresh_token: str) -> dict:
    return _token_request({"grant_type": "refresh_token", "refresh_token": refresh_token})


def whoami(access_token: str) -> dict:
    r = httpx.get(f"{API}/users/me", headers={"Authorization": f"Bearer {access_token}"}, timeout=20)
    if r.status_code >= 400:
        raise RuntimeError(f"X refused the profile lookup (HTTP {r.status_code}): {r.text[:200]}")
    return r.json()["data"]


def _upload_media(access_token: str, image_url: str) -> str | None:
    """Best-effort image attach. Any failure falls back to a text-only post."""
    try:
        img = httpx.get(image_url, timeout=30).content
        r = httpx.post(f"{API}/media/upload", headers={"Authorization": f"Bearer {access_token}"},
                       data={"media_category": "tweet_image"}, files={"media": ("evidence.jpg", img, "image/jpeg")}, timeout=60)
        if r.status_code in (200, 201):
            j = r.json()
            return str((j.get("data") or j).get("id") or j.get("media_id_string"))
    except Exception:
        pass
    return None


class XProvider:
    name = "x"

    def publish(self, access_token: str, text: str, image_url: str | None) -> PostResult:
        body: dict = {"text": text}
        if image_url and (mid := _upload_media(access_token, image_url)):
            body["media"] = {"media_ids": [mid]}
        try:
            r = httpx.post(f"{API}/tweets", json=body, headers={"Authorization": f"Bearer {access_token}"}, timeout=30)
        except (httpx.TimeoutException, httpx.TransportError) as e:
            raise UncertainPublish(str(e))
        if r.status_code in (200, 201):
            pid = r.json()["data"]["id"]
            return PostResult(pid, f"https://x.com/i/web/status/{pid}")
        raise PublishError(f"X API {r.status_code}: {r.text[:200]}")
