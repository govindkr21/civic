"""Media storage. Cloudinary when configured, otherwise Supabase Storage.

Every upload is resized and re-encoded with Pillow, which also strips EXIF/GPS/device metadata.
The untouched original is only kept (private Supabase bucket) when KEEP_ORIGINAL_IMAGES=true.
"""
import hashlib
import io
import logging
import re
import time
import uuid

import httpx
from PIL import Image, ImageOps

from app.core.config import settings

PUBLIC_BUCKET = "evidence"
PRIVATE_BUCKET = "evidence-original"
MAX_BYTES = 12 * 1024 * 1024
_buckets_ready = False
Image.MAX_IMAGE_PIXELS = 50_000_000  # Pillow refuses images over twice this (decompression bombs)
log = logging.getLogger("media")


def sanitize_image(data: bytes) -> bytes:
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("RGB")  # apply rotation, then drop all metadata
    img.thumbnail((1600, 1600))  # plenty for a phone screen and for AI screening
    out = io.BytesIO()
    img.save(out, "JPEG", quality=78, optimize=True, progressive=True)
    return out.getvalue()


def _sb_headers() -> dict:
    return {"apikey": settings.supabase_secret_key, "Authorization": f"Bearer {settings.supabase_secret_key}"}


def _ensure_buckets() -> None:
    global _buckets_ready
    if _buckets_ready:
        return
    for name, public in ((PUBLIC_BUCKET, True), (PRIVATE_BUCKET, False)):
        httpx.post(f"{settings.supabase_url}/storage/v1/bucket", headers=_sb_headers(),
                   json={"id": name, "name": name, "public": public})  # 400 if it already exists: fine
    _buckets_ready = True


def _supabase_put(bucket: str, path: str, data: bytes, content_type: str) -> None:
    r = httpx.post(f"{settings.supabase_url}/storage/v1/object/{bucket}/{path}",
                   headers={**_sb_headers(), "Content-Type": content_type, "x-upsert": "true"}, content=data, timeout=60)
    r.raise_for_status()


def _cloudinary_upload(data: bytes, folder: str, public_id: str) -> str:
    ts = int(time.time())
    to_sign = f"folder={folder}&public_id={public_id}&timestamp={ts}{settings.cloudinary_api_secret}"
    sig = hashlib.sha1(to_sign.encode()).hexdigest()
    r = httpx.post(
        f"https://api.cloudinary.com/v1_1/{settings.cloudinary_cloud_name}/image/upload",
        data={"api_key": settings.cloudinary_api_key, "timestamp": ts, "folder": folder, "public_id": public_id, "signature": sig},
        files={"file": ("evidence.jpg", data, "image/jpeg")}, timeout=60)
    r.raise_for_status()
    return r.json()["secure_url"]


def store_image(raw: bytes, user_id: str) -> dict:
    if len(raw) > MAX_BYTES:
        raise ValueError("Image is too large (max 12 MB)")
    try:
        clean = sanitize_image(raw)
    except Exception:
        raise ValueError("File is not a valid image")
    name = f"{uuid.uuid4()}.jpg"
    _ensure_buckets()
    if settings.keep_original_images:
        _supabase_put(PRIVATE_BUCKET, f"{user_id}/{name}", raw, "application/octet-stream")
    if settings.cloudinary_cloud_name and settings.cloudinary_api_key and settings.cloudinary_api_secret:
        url, provider = _cloudinary_upload(clean, "civic-vigilance", name[:-4]), "cloudinary"
    else:
        _supabase_put(PUBLIC_BUCKET, name, clean, "image/jpeg")
        url, provider = f"{settings.supabase_url}/storage/v1/object/public/{PUBLIC_BUCKET}/{name}", "supabase"
    return {"url": url, "type": "image", "provider": provider}


def is_trusted_media_url(url: str) -> bool:
    """Only the exact shape of URL that our own upload endpoint returns (no other folders, transforms or "fetch" URLs)."""
    patterns = [re.escape(f"{settings.supabase_url}/storage/v1/object/public/{PUBLIC_BUCKET}/") + r"[0-9a-f-]{36}\.jpg"]
    if settings.cloudinary_cloud_name:
        patterns.append(re.escape(f"https://res.cloudinary.com/{settings.cloudinary_cloud_name}/image/upload/")
                        + r"v\d+/(civic-vigilance/)?[A-Za-z0-9_-]+\.jpg")
    return any(re.fullmatch(p, url) for p in patterns)


def _cloudinary_destroy(public_id: str) -> None:
    ts = int(time.time())
    sig = hashlib.sha1(f"invalidate=true&public_id={public_id}&timestamp={ts}{settings.cloudinary_api_secret}".encode()).hexdigest()
    r = httpx.post(f"https://api.cloudinary.com/v1_1/{settings.cloudinary_cloud_name}/image/destroy", timeout=30,
                   data={"api_key": settings.cloudinary_api_key, "public_id": public_id, "invalidate": "true",
                         "timestamp": ts, "signature": sig})
    r.raise_for_status()
    if r.json().get("result") != "ok":
        log.warning("Cloudinary did not delete %s: %s", public_id, r.json().get("result"))


def _supabase_delete(bucket: str, paths: list[str]) -> None:
    if paths:
        httpx.request("DELETE", f"{settings.supabase_url}/storage/v1/object/{bucket}", headers=_sb_headers(),
                      json={"prefixes": paths}, timeout=30).raise_for_status()


def delete_media(urls: list[str], user_id: str, all_originals: bool = False) -> None:
    """Best effort: removes public copies and private originals. Failures are logged for manual clean-up."""
    originals: list[str] = []
    public: list[str] = []
    for url in urls:
        try:
            name = url.rsplit("/", 1)[-1]
            originals.append(f"{user_id}/{name}")
            if url.startswith("https://res.cloudinary.com/"):
                _cloudinary_destroy(re.sub(r"^.*?/upload/v\d+/", "", url).rsplit(".", 1)[0])
            else:
                public.append(name)
        except Exception:
            log.exception("could not delete %s", url)
    try:
        _supabase_delete(PUBLIC_BUCKET, public)
        if all_originals:  # includes uploads that were never attached to a report
            r = httpx.post(f"{settings.supabase_url}/storage/v1/object/list/{PRIVATE_BUCKET}", headers=_sb_headers(),
                           json={"prefix": str(user_id), "limit": 1000}, timeout=30)
            r.raise_for_status()
            originals = [f"{user_id}/{o['name']}" for o in r.json()]
        _supabase_delete(PRIVATE_BUCKET, originals)
    except Exception:
        log.exception("could not delete stored files for user %s", user_id)
