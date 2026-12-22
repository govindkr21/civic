from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import CurrentUser, get_current_user

router = APIRouter(prefix="/notifications", tags=["notifications"])


class DeviceToken(BaseModel):
    token: str = Field(max_length=200, pattern=r"^Expo(nent)?PushToken\[.+\]$")
    platform: Literal["android", "ios"] = "android"


@router.get("")
def list_notifications(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.execute(text("""select n.id, n.kind, n.title, n.body, n.read, n.created_at, r.report_number
        from notifications n left join reports r on r.id = n.report_id where n.user_id = :u order by n.created_at desc limit 50"""),
        {"u": user.id}).mappings().all())


@router.post("/read", status_code=204)
def mark_read(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(text("update notifications set read = true where user_id = :u"), {"u": user.id})
    db.commit()


@router.post("/device-token", status_code=204)
def device_token(body: DeviceToken, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(text("insert into device_tokens (token, user_id, platform) values (:t,:u,:p) on conflict (token) do update set user_id = :u"),
               {"t": body.token, "u": user.id, "p": body.platform})
    db.commit()
