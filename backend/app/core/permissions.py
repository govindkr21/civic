from fastapi import Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import CurrentUser, get_current_user


def active_user(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)) -> CurrentUser:
    if db.execute(text("select suspended from profiles where id = :i"), {"i": user.id}).scalar():
        raise HTTPException(403, "Your account is suspended for breaking the Terms of Use. Contact support to appeal.")
    return user


def require_role(*roles: str):
    def dep(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)) -> CurrentUser:
        role = db.execute(text("select role from profiles where id = :i"), {"i": user.id}).scalar()
        if role not in roles:
            raise HTTPException(403, "Insufficient permissions")
        return user
    return dep
