import html

from fastapi import APIRouter, Depends
from fastapi.responses import HTMLResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db

router = APIRouter(include_in_schema=False)


@router.get("/r/{report_number}", response_class=HTMLResponse)
def share_page(report_number: str, db: Session = Depends(get_db)):
    r = db.execute(text("""select r.report_number, coalesce(r.edited_caption, r.ai_caption, r.description, 'Civic issue') cap, r.status,
        (select media_url from report_media m where m.report_id = r.id limit 1) img
        from reports r left join publishing_preferences pp on pp.report_id = r.id
        where r.report_number = :n and r.status in ('published','verified','action_in_progress','resolved') and coalesce(pp.civic_feed, true)"""),
        {"n": report_number}).mappings().first()
    if not r:
        return HTMLResponse("<h1>Report not found</h1>", status_code=404)
    cap, img = html.escape(r["cap"]), html.escape(r["img"] or "")
    return HTMLResponse(f"""<!doctype html><meta charset=utf-8><title>Civic Vigilance {r['report_number']}</title>
<meta property="og:title" content="Civic Vigilance report {r['report_number']}"><meta property="og:description" content="{cap}">
<meta property="og:image" content="{img}"><meta name=viewport content="width=device-width,initial-scale=1">
<body style="font-family:sans-serif;max-width:560px;margin:24px auto;padding:0 16px"><h2>Civic Vigilance</h2>
<img src="{img}" style="width:100%;border-radius:10px"><p>{cap}</p><small>Status: {html.escape(r['status'])} · {r['report_number']}</small>""")
