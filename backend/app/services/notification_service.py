import httpx
from sqlalchemy import text
from sqlalchemy.orm import Session

EXPO_PUSH = "https://exp.host/--/api/v2/push/send"
OFFICIAL_KINDS = {"status", "official_approved", "official_hold", "official_rejected"}


def create(db: Session, user_id, kind: str, title: str, body: str | None = None, report_id=None) -> None:
    db.execute(text("insert into notifications (user_id, kind, title, body, report_id) values (:u,:k,:t,:b,:r)"),
               {"u": user_id, "k": kind, "t": title, "b": body, "r": report_id})
    column = "notify_official" if kind in OFFICIAL_KINDS else "notify_status"
    tokens = [r[0] for r in db.execute(text(f"""select d.token from device_tokens d join profiles p on p.id = d.user_id
        where d.user_id = :u and p.{column}"""), {"u": user_id})]
    if tokens:
        try:  # push is best-effort and must never break the job that triggered it
            httpx.post(EXPO_PUSH, json=[{"to": t, "title": title, "body": body or "", "sound": "default",
                                         "data": {"report_id": str(report_id) if report_id else None}} for t in tokens], timeout=10)
        except Exception:
            pass
