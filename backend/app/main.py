import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import admin, auth, health, media, notifications, pages, publishing, reports, safety, share, social, users
from app.core.bodylimit import BodyLimit
from app.core.config import settings
from app.workers import dispatcher


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop = threading.Event()
    if settings.run_embedded_worker:
        for _ in range(max(1, settings.worker_threads)):
            threading.Thread(target=dispatcher.loop, args=(stop,), daemon=True).start()
    yield
    stop.set()


# In production: no public API docs, and no wildcard CORS (the mobile app needs none; list the admin dashboard's origin).
_prod = settings.is_production
_docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if _prod else {}
_origins = [o for o in settings.cors_origins if not (_prod and o == "*")]
if settings.site_origin.rstrip("/") not in _origins:
    _origins.append(settings.site_origin.rstrip("/"))
print("CORS allowed origins:", _origins, flush=True)

app = FastAPI(title=settings.app_name, lifespan=lifespan, **_docs)
app.add_middleware(BodyLimit, max_bytes=13 * 1024 * 1024)
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if _prod:
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    return response


for r in (health, auth, users, reports, media, publishing, social, notifications, admin, safety):
    app.include_router(r.router, prefix="/api/v1")
app.include_router(share.router)
app.include_router(pages.router)
