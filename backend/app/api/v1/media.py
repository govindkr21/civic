from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.core.permissions import active_user
from app.core.ratelimit import limit
from app.core.security import CurrentUser, get_current_user
from app.services import media_service

router = APIRouter(prefix="/media", tags=["media"])


@router.post("", status_code=201, dependencies=[Depends(limit("media", 30, 3600))])
def upload(file: UploadFile = File(...), user: CurrentUser = Depends(active_user)):
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(415, "Only images are supported")
    try:
        return media_service.store_image(file.file.read(media_service.MAX_BYTES + 1), user.id)
    except ValueError as e:
        raise HTTPException(422, str(e))
