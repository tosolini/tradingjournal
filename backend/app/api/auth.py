from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.deps import ACCESS_TOKEN_COOKIE, get_current_user, get_session_user
from app.i18n import localized_error
from app.models import User
from app.schemas import (
    LoginRequest,
    TokenResponse,
    UserCreate,
    UserPreferencesResponse,
    UserPreferencesUpdate,
    UserResponse,
    UserUpdate,
)
from app.security import create_access_token, hash_password, verify_password
from app.services.password_policy import is_registration_open, validate_password
from app.services.rate_limiter import auth_rate_limiter, get_client_ip
from app.services.ssrf import validate_external_url

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _merge_preferences(current: dict, updates: dict) -> dict:
    merged = dict(current)
    for key, value in updates.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _merge_preferences(merged[key], value)
        else:
            merged[key] = value
    return merged


@router.post("/register", response_model=UserResponse)
def register(payload: UserCreate, request: Request, db: Session = Depends(get_db)):
    client_ip = get_client_ip(request)
    allowed, retry_after = auth_rate_limiter.check_and_record(
        f"register:{client_ip}",
        max_attempts=settings.auth_rate_limit_max_attempts,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many registration attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )
    if not is_registration_open(db):
        raise localized_error(
            status_code=status.HTTP_403_FORBIDDEN,
            code="errors.registration_closed",
            request=request,
        )
    validate_password(payload.password, db, request=request)
    existing = db.execute(
        select(User).where(or_(User.email == payload.email, User.username == payload.username))
    ).scalar_one_or_none()
    if existing:
        raise localized_error(status_code=400, code="errors.user_already_exists")

    user = User(
        email=payload.email,
        username=payload.username,
        hashed_password=hash_password(payload.password),
        role="user",
        must_change_password=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    response: Response = None,  # type: ignore[assignment]
):
    client_ip = get_client_ip(request)
    identifier = (payload.username_or_email or "").strip().lower()
    allowed, retry_after = auth_rate_limiter.check_and_record(
        f"login:{client_ip}:{identifier}",
        max_attempts=settings.auth_rate_limit_max_attempts,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )
    user = db.execute(
        select(User).where(
            or_(
                User.email == payload.username_or_email,
                User.username == payload.username_or_email,
            )
        )
    ).scalar_one_or_none()
    if not user or not user.is_active or not verify_password(payload.password, user.hashed_password):
        raise localized_error(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="errors.invalid_credentials",
            request=request,
        )
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    token = create_access_token(user.username)
    if response is not None:
        response.set_cookie(
            key=ACCESS_TOKEN_COOKIE,
            value=token,
            httponly=True,
            secure=settings.effective_cookie_secure,
            samesite="lax",
            max_age=settings.jwt_access_token_expire_minutes * 60,
            path="/",
        )
    return TokenResponse(
        access_token=token,
        must_change_password=user.must_change_password,
    )


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(key=ACCESS_TOKEN_COOKIE, path="/", samesite="lax")
    return {"ok": True}


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_session_user)):
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: UserUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_session_user),
):
    if payload.new_password:
        if not payload.current_password:
            raise localized_error(status_code=400, code="errors.current_password_required")
        if not verify_password(payload.current_password, current_user.hashed_password):
            raise localized_error(status_code=400, code="errors.invalid_credentials", request=request)
        validate_password(payload.new_password, db, request=request)
        current_user.hashed_password = hash_password(payload.new_password)
        current_user.password_changed_at = datetime.now(timezone.utc)
        current_user.must_change_password = False

    if payload.email and payload.email != current_user.email:
        conflict = db.execute(select(User).where(User.email == payload.email)).scalar_one_or_none()
        if conflict:
            raise localized_error(status_code=400, code="errors.user_already_exists")
        current_user.email = payload.email

    if payload.username and payload.username != current_user.username:
        conflict = db.execute(select(User).where(User.username == payload.username)).scalar_one_or_none()
        if conflict:
            raise localized_error(status_code=400, code="errors.user_already_exists")
        current_user.username = payload.username

    if payload.timezone is not None:
        current_user.timezone = payload.timezone or None

    db.commit()
    db.refresh(current_user)
    return current_user


@router.get("/preferences", response_model=UserPreferencesResponse)
def get_preferences(current_user: User = Depends(get_current_user)):
    preferences = current_user.preferences or {}
    return UserPreferencesResponse(preferences=preferences)


@router.patch("/preferences", response_model=UserPreferencesResponse)
def update_preferences(
    payload: UserPreferencesUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    llm_cfg = payload.preferences.get("llm_config")
    if isinstance(llm_cfg, dict):
        raw_base_url = llm_cfg.get("base_url")
        if isinstance(raw_base_url, str) and raw_base_url.strip():
            provider = str(llm_cfg.get("provider") or "").strip().lower()
            allow_private = settings.allow_local_llm_urls if provider == "ollama" else False
            try:
                llm_cfg["base_url"] = validate_external_url(raw_base_url, allow_private=allow_private)
            except ValueError as exc:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    existing = current_user.preferences or {}
    current_user.preferences = _merge_preferences(existing, payload.preferences)
    db.commit()
    db.refresh(current_user)
    return UserPreferencesResponse(preferences=current_user.preferences or {})
