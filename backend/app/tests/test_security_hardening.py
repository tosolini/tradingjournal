"""Security hardening tests: headers, HttpOnly cookies, rate limiting, SSRF, and uploads."""
import asyncio
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi import HTTPException, Response, UploadFile
from starlette.datastructures import Headers

from app.api.auth import login, logout, update_preferences
from app.api.uploads import MAX_UPLOAD_BYTES, upload_trade_image
from app.config import settings
from app.deps import ACCESS_TOKEN_COOKIE, get_current_user
from app.main import add_security_headers
from app.models import Account, Broker, Trade, User
from app.schemas import LoginRequest, UserPreferencesUpdate
from app.security import hash_password
from app.services.ssrf import validate_external_url


def _fake_request(path: str = "/api/auth/me", host: str = "127.0.0.1", cookies: dict | None = None):
    return SimpleNamespace(
        url=SimpleNamespace(path=path),
        client=SimpleNamespace(host=host),
        cookies=cookies or {},
        headers={},
    )


def _create_user(db, username: str = "secuser", password: str = "Str0ngPass!99") -> User:
    user = User(
        email=f"{username}@example.com",
        username=username,
        hashed_password=hash_password(password),
        role="user",
        is_active=True,
        must_change_password=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_security_headers_middleware():
    async def _call_next(_req):
        return Response(content="ok", status_code=200)

    health_resp = asyncio.run(add_security_headers(_fake_request("/health"), _call_next))
    assert health_resp.headers.get("x-content-type-options") == "nosniff"
    assert health_resp.headers.get("x-frame-options") == "DENY"
    assert health_resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in health_resp.headers.get("permissions-policy", "")
    assert "content-security-policy" not in health_resp.headers

    api_resp = asyncio.run(add_security_headers(_fake_request("/api/auth/me"), _call_next))
    assert api_resp.headers.get("content-security-policy") == "default-src 'none'; frame-ancestors 'none'"


def test_httponly_cookie_login_and_logout(db):
    _create_user(db, "cookieuser", "Str0ngPass!99")
    resp = Response()
    token_resp = login(
        LoginRequest(username_or_email="cookieuser", password="Str0ngPass!99"),
        _fake_request("/api/auth/login"),
        db,
        resp,
    )
    set_cookie = resp.headers.get("set-cookie", "")
    assert f"{ACCESS_TOKEN_COOKIE}={token_resp.access_token}" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "samesite=lax" in set_cookie.lower()

    # Cookie-authenticated request works without Authorization header
    resolved = get_current_user(
        token=None,
        db=db,
        request=_fake_request("/api/auth/me", cookies={ACCESS_TOKEN_COOKIE: token_resp.access_token}),
    )
    assert resolved.username == "cookieuser"

    # Logout clears the cookie
    out_resp = Response()
    logout(out_resp)
    out_cookie = out_resp.headers.get("set-cookie", "")
    assert f"{ACCESS_TOKEN_COOKIE}=" in out_cookie
    assert "Max-Age=0" in out_cookie or "max-age=0" in out_cookie.lower()


def test_auth_login_rate_limiting(db, monkeypatch):
    _create_user(db, "ratelimituser", "Str0ngPass!99")
    monkeypatch.setattr(settings, "auth_rate_limit_max_attempts", 3)
    monkeypatch.setattr(settings, "auth_rate_limit_window_seconds", 60)

    req = _fake_request("/api/auth/login", host="10.20.30.40")
    for _ in range(3):
        with pytest.raises(HTTPException) as exc:
            login(LoginRequest(username_or_email="ratelimituser", password="WrongPassword1"), req, db)
        assert exc.value.status_code == 401

    with pytest.raises(HTTPException) as blocked:
        login(LoginRequest(username_or_email="ratelimituser", password="Str0ngPass!99"), req, db)
    assert blocked.value.status_code == 429
    assert blocked.value.headers and "Retry-After" in blocked.value.headers


def test_ssrf_validation_blocks_private_and_metadata_ips():
    for bad_url in [
        "http://169.254.169.254/latest/meta-data/",
        "http://127.0.0.1:8000/v1",
        "http://10.0.0.1/v1",
        "ftp://example.com/v1",
        "http://user:pass@example.com/v1",
    ]:
        with pytest.raises(ValueError):
            validate_external_url(bad_url, allow_private=False)

    # Even when allow_private=True (e.g. Ollama), link-local metadata must remain blocked
    with pytest.raises(ValueError):
        validate_external_url("http://169.254.169.254/latest/meta-data/", allow_private=True)

    # Loopback is permitted only when allow_private=True
    assert validate_external_url("http://127.0.0.1:11434/", allow_private=True) == "http://127.0.0.1:11434"


def test_preferences_rejects_ssrf_llm_base_url(db):
    user = _create_user(db, "ssrfuser", "Str0ngPass!99")
    with pytest.raises(HTTPException) as exc:
        update_preferences(
            UserPreferencesUpdate(
                preferences={"llm_config": {"provider": "openai", "base_url": "http://169.254.169.254/latest/meta-data"}}
            ),
            db=db,
            current_user=user,
        )
    assert exc.value.status_code == 422


def test_upload_magic_bytes_and_size_cap(db, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "media_root", str(tmp_path))
    user = _create_user(db, "uploaduser", "Str0ngPass!99")
    broker = Broker(user_id=user.id, name="TestBroker", broker_profile="custom", fee_mode="flat")
    db.add(broker)
    db.flush()
    account = Account(user_id=user.id, broker_id=broker.id, name="Main", base_currency="EUR")
    db.add(account)
    db.flush()
    trade = Trade(
        user_id=user.id,
        account_id=account.id,
        symbol="AAPL",
        market="US",
        side="long",
        status="open",
    )
    db.add(trade)
    db.commit()
    db.refresh(trade)

    req = _fake_request("/api/uploads/trade")

    # 1. Spoofed Content-Type with SVG payload must be rejected (415)
    fake_upload = UploadFile(
        file=BytesIO(b"<svg onload=alert(1)>"),
        filename="evil.png",
        headers=Headers({"content-type": "image/png"}),
    )
    with pytest.raises(HTTPException) as exc_svg:
        upload_trade_image(trade.id, req, file=fake_upload, db=db, current_user=user)
    assert exc_svg.value.status_code == 415

    # 2. Valid PNG bytes with misleading .svg filename are saved with canonical .png extension
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
    valid_upload = UploadFile(
        file=BytesIO(png_bytes),
        filename="trick.svg",
        headers=Headers({"content-type": "image/png"}),
    )
    res = upload_trade_image(trade.id, req, file=valid_upload, db=db, current_user=user)
    assert res["original_path"].endswith(".png")
    assert res["mime_type"] == "image/png"

    # 3. Oversized upload (> MAX_UPLOAD_BYTES) must be rejected (413)
    oversized = UploadFile(
        file=BytesIO(png_bytes + b"0" * MAX_UPLOAD_BYTES),
        filename="big.png",
        headers=Headers({"content-type": "image/png"}),
    )
    with pytest.raises(HTTPException) as exc_big:
        upload_trade_image(trade.id, req, file=oversized, db=db, current_user=user)
    assert exc_big.value.status_code == 413
