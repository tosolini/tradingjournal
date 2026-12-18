"""Unit tests for daily portfolio snapshot backfilling."""
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models import Account, Asset, Holding, PortfolioSnapshot, User
from app.services.portfolio import backfill_portfolio_snapshots


@pytest.fixture
def sqlite_db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine)
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def _seed_user_holding(db, *, username: str, email: str, symbol: str, entry_date: date, exit_date: date | None = None):
    user = User(email=email, username=username, hashed_password="x", role="user")
    db.add(user)
    db.flush()
    acc = Account(user_id=user.id, name="Main", base_currency="EUR")
    db.add(acc)
    db.flush()
    asset = Asset(user_id=user.id, symbol=symbol, name=symbol, exchange="NYSE", instrument_type="equity")
    db.add(asset)
    db.flush()
    holding = Holding(
        user_id=user.id,
        account_id=acc.id,
        asset_id=asset.id,
        quantity=Decimal("10"),
        avg_cost=Decimal("100"),
        entry_date=entry_date,
        exit_date=exit_date,
    )
    db.add(holding)
    db.commit()
    return user, acc, asset, holding


def test_backfill_creates_missing_snapshots_and_respects_existing(sqlite_db):
    today = date.today()
    d1 = today - timedelta(days=3)
    d2 = today - timedelta(days=2)
    d3 = today - timedelta(days=1)

    user, acc, _, _ = _seed_user_holding(
        sqlite_db,
        username="u1",
        email="u1@example.com",
        symbol="AAPL",
        entry_date=d1,
    )

    # Pre-existing snapshot on d2 must NOT be overwritten when overwrite=False
    existing = PortfolioSnapshot(
        account_id=acc.id,
        snapshot_date=d2,
        total_value=Decimal("999"),
        total_cost=Decimal("1000"),
        total_return=Decimal("-1"),
        total_return_pct=Decimal("-0.1"),
    )
    sqlite_db.add(existing)
    sqlite_db.commit()

    mock_prices = {
        d1.isoformat(): Decimal("105"),
        d2.isoformat(): Decimal("110"),
        d3.isoformat(): Decimal("115"),
    }

    with patch("app.services.portfolio._fetch_asset_historical_prices", return_value=mock_prices):
        res = backfill_portfolio_snapshots(sqlite_db, user.id, days=10, overwrite=False)

    assert res["created"] == 2
    assert res["updated"] == 0
    assert res["skipped"] == 1

    rows = sqlite_db.execute(
        select(PortfolioSnapshot)
        .where(PortfolioSnapshot.account_id == acc.id)
        .order_by(PortfolioSnapshot.snapshot_date)
    ).scalars().all()
    assert [r.snapshot_date for r in rows] == [d1, d2, d3]
    assert rows[0].total_value == Decimal("1050")
    assert rows[1].total_value == Decimal("999")  # untouched
    assert rows[2].total_value == Decimal("1150")


def test_backfill_respects_exit_date_and_user_isolation(sqlite_db):
    today = date.today()
    d1 = today - timedelta(days=3)
    d2 = today - timedelta(days=2)
    d3 = today - timedelta(days=1)

    user1, acc1, _, _ = _seed_user_holding(
        sqlite_db,
        username="u1",
        email="u1@example.com",
        symbol="AAPL",
        entry_date=d1,
        exit_date=d2,  # exited on d2 -> only open on d1
    )
    user2, acc2, _, _ = _seed_user_holding(
        sqlite_db,
        username="u2",
        email="u2@example.com",
        symbol="MSFT",
        entry_date=d1,
    )

    mock_prices = {
        d1.isoformat(): Decimal("102"),
        d2.isoformat(): Decimal("104"),
        d3.isoformat(): Decimal("106"),
    }

    with patch("app.services.portfolio._fetch_asset_historical_prices", return_value=mock_prices):
        res = backfill_portfolio_snapshots(sqlite_db, user1.id, days=10)

    assert res["created"] == 1
    u1_rows = sqlite_db.execute(
        select(PortfolioSnapshot).where(PortfolioSnapshot.account_id == acc1.id)
    ).scalars().all()
    u2_rows = sqlite_db.execute(
        select(PortfolioSnapshot).where(PortfolioSnapshot.account_id == acc2.id)
    ).scalars().all()
    assert len(u1_rows) == 1
    assert u1_rows[0].snapshot_date == d1
    assert len(u2_rows) == 0
