"""Account deletion, shared by the app (API) and the public web page."""
import httpx
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.services import media_service


def delete_account(db: Session, user_id: str) -> bool:
    """Deletes the auth user (profile, reports, media rows and tokens cascade), then the stored photos.

    Registration details are kept for 180 days, as the IT Rules require, then purged."""
    urls = db.execute(text("select m.media_url from report_media m join reports r on r.id = m.report_id where r.user_id = :u"),
                      {"u": user_id}).scalars().all()
    db.execute(text("update social_publish_jobs set status = 'cancelled' where user_id = :u and status in ('pending','uncertain')"), {"u": user_id})
    # Other people's reports may point at these as "duplicate of".
    db.execute(text("update reports set duplicate_of = null where duplicate_of in (select id from reports where user_id = :u)"), {"u": user_id})
    db.execute(text("""insert into retained_registrations (user_id, email, display_name, username, registered_at)
        select u.id, u.email, p.display_name, p.username, u.created_at from auth.users u left join profiles p on p.id = u.id where u.id = :u
        on conflict (user_id) do update set deleted_at = now()"""), {"u": user_id})
    db.commit()
    h = {"apikey": settings.supabase_secret_key, "Authorization": f"Bearer {settings.supabase_secret_key}"}
    r = httpx.delete(f"{settings.supabase_url}/auth/v1/admin/users/{user_id}", headers=h, timeout=20)
    if r.status_code not in (200, 204):
        db.execute(text("delete from retained_registrations where user_id = :u"), {"u": user_id})  # account still exists
        db.commit()
        return False
    media_service.delete_media(urls, user_id, all_originals=True)
    return True


def purge_expired_registrations(db: Session) -> None:
    db.execute(text("delete from retained_registrations where deleted_at < now() - interval '180 days'"))
    db.commit()
