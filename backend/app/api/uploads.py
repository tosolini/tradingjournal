import json
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import settings


MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_ANNOTATIONS_BYTES = 1 * 1024 * 1024  # 1 MB


def _detect_image_type(data: bytes) -> tuple[str, str] | None:
    """Verify image magic bytes and return (canonical_mime, canonical_extension)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif", ".gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    return None


def _read_and_validate_image(file: UploadFile) -> tuple[bytes, str, str]:
    """Read upload with size cap and verify both Content-Type and magic bytes."""
    _require_allowed_image_type(file)
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = file.file.read(64 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File too large. Maximum size is {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    data = b"".join(chunks)
    detected = _detect_image_type(data)
    if detected is None:
        raise HTTPException(
            status_code=415,
            detail="Invalid image content. Allowed: PNG, JPEG, GIF, WebP.",
        )
    mime_type, ext = detected
    return data, mime_type, ext


def _resolve_media_path(path: str | Path) -> Path:
    media_root = Path(settings.media_root).resolve()
    candidate = Path(path).resolve()

    if media_root not in candidate.parents and candidate != media_root:
        raise ValueError(f"Path escapes media root: {path}")
    return candidate
from app.database import get_db
from app.deps import get_current_user
from app.i18n import localized_error
from app.models import Trade, TradeImage, User

router = APIRouter(prefix="/api/uploads", tags=["uploads"])

# Images only, explicitly excluding scriptable types (SVG, HTML).
ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp"}


def _require_allowed_image_type(file: UploadFile) -> None:
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Unsupported media type. Allowed: PNG, JPEG, GIF, WebP.",
        )


@router.post("/trade/{trade_id}")
def upload_trade_image(
    trade_id: int,
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    trade = db.get(Trade, trade_id)
    if not trade or trade.user_id != current_user.id:
        raise localized_error(status_code=404, code="errors.trade_not_found", request=request)

    raw_bytes, canonical_mime, canonical_ext = _read_and_validate_image(file)

    media_root = Path(settings.media_root)
    media_root.mkdir(parents=True, exist_ok=True)
    file_name = f"{uuid4().hex}{canonical_ext}"
    destination = media_root / file_name

    destination.write_bytes(raw_bytes)

    image = TradeImage(
        trade_id=trade_id,
        original_path=str(destination),
        mime_type=canonical_mime,
    )
    db.add(image)
    db.commit()
    db.refresh(image)

    return {
        "id": image.id,
        "trade_id": image.trade_id,
        "original_path": image.original_path,
        "mime_type": image.mime_type,
    }


@router.post("/trade-images/{image_id}/annotated")
def save_annotated_trade_image(
    image_id: int,
    request: Request,
    file: UploadFile = File(...),
    annotations_json: str | None = Form(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    image = db.get(TradeImage, image_id)
    if not image:
        raise localized_error(status_code=404, code="errors.image_not_found", request=request)

    trade = db.get(Trade, image.trade_id)
    if not trade or trade.user_id != current_user.id:
        raise localized_error(status_code=404, code="errors.trade_not_found", request=request)

    raw_bytes, _, canonical_ext = _read_and_validate_image(file)

    if annotations_json is not None:
        if len(annotations_json.encode("utf-8")) > MAX_ANNOTATIONS_BYTES:
            raise HTTPException(status_code=413, detail="annotations_json exceeds maximum allowed size.")
        try:
            json.loads(annotations_json)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="annotations_json must be valid JSON.") from exc

    media_root = Path(settings.media_root)
    media_root.mkdir(parents=True, exist_ok=True)
    destination = media_root / f"{uuid4().hex}_annotated{canonical_ext}"

    destination.write_bytes(raw_bytes)

    if image.annotated_path:
        try:
            old_annotated = _resolve_media_path(image.annotated_path)
            if old_annotated.exists() and old_annotated != destination:
                old_annotated.unlink()
        except (ValueError, OSError):
            pass

    image.annotated_path = str(destination)
    if annotations_json is not None:
        image.annotations_json = annotations_json
    db.commit()
    db.refresh(image)

    return {
        "id": image.id,
        "trade_id": image.trade_id,
        "original_path": image.original_path,
        "annotated_path": image.annotated_path,
        "annotations_json": image.annotations_json,
        "mime_type": image.mime_type,
    }


@router.delete("/trade-images/{image_id}")
def delete_trade_image(
    image_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    image = db.get(TradeImage, image_id)
    if not image:
        raise localized_error(status_code=404, code="errors.image_not_found", request=request)

    trade = db.get(Trade, image.trade_id)
    if not trade or trade.user_id != current_user.id:
        raise localized_error(status_code=404, code="errors.trade_not_found", request=request)

    for raw_path in (image.original_path, image.annotated_path):
        if not raw_path:
            continue
        try:
            file_path = _resolve_media_path(raw_path)
            if file_path.exists():
                file_path.unlink()
        except (ValueError, OSError):
            pass

    db.delete(image)
    db.commit()
    return {"deleted": True, "id": image_id}


@router.get("/trade-images/{image_id}/content")
def get_trade_image_content(
    image_id: int,
    request: Request,
    variant: str = Query(default="original"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    image = db.get(TradeImage, image_id)
    if not image:
        raise localized_error(status_code=404, code="errors.image_not_found", request=request)

    trade = db.get(Trade, image.trade_id)
    if not trade or trade.user_id != current_user.id:
        raise localized_error(status_code=404, code="errors.trade_not_found", request=request)

    if variant not in {"original", "annotated"}:
        raise localized_error(status_code=400, code="errors.invalid_variant", request=request)

    path = image.original_path if variant == "original" else image.annotated_path
    if not path:
        raise localized_error(status_code=404, code="errors.image_variant_not_found", request=request)

    try:
        file_path = _resolve_media_path(path)
    except ValueError:
        raise localized_error(status_code=404, code="errors.image_file_not_found", request=request)

    if not file_path.exists():
        raise localized_error(status_code=404, code="errors.image_file_not_found", request=request)

    if variant == "annotated":
        media_type = "image/png"
    elif image.mime_type in ALLOWED_IMAGE_TYPES:
        media_type = image.mime_type
    else:
        media_type = "application/octet-stream"

    headers = {"X-Content-Type-Options": "nosniff"}
    if media_type == "application/octet-stream":
        headers["Content-Disposition"] = f'attachment; filename="trade-image-{image_id}"'

    return FileResponse(path=file_path, media_type=media_type, headers=headers)
