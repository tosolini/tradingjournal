from app.api.exchanges import seed_directa_exchanges
from app.models import Exchange, User
from app.schemas import ExchangeResponse
from app.security import hash_password
from app.seeds.directa_exchanges import DIRECTA_EXCHANGES


def test_directa_seed_us_exchanges_have_23_5_extended_hours():
    by_name = {item["name"]: item for item in DIRECTA_EXCHANGES}
    for name in ("NYSE", "NASDAQ"):
        entry = by_name[name]
        assert entry["timezone"] == "America/New_York"
        assert entry["open_time"] == "09:30"
        assert entry["close_time"] == "16:00"
        assert entry["extended_open_time"] == "21:00"
        assert entry["extended_close_time"] == "20:00"


def test_seed_directa_syncs_extended_hours_for_existing_and_new(db):
    user = User(
        email="ext@example.com",
        username="extuser",
        hashed_password=hash_password("Pass123!"),
        role="user",
    )
    db.add(user)
    db.commit()

    # Pre-existing NYSE without extended hours
    nyse = Exchange(
        user_id=user.id,
        name="NYSE",
        mic="XNYS",
        country="US",
        currency="USD",
        timezone="America/New_York",
        open_time="09:30",
        close_time="16:00",
    )
    db.add(nyse)
    db.commit()

    exchanges = seed_directa_exchanges(db=db, current_user=user)
    by_name = {ex.name: ex for ex in exchanges}

    for name in ("NYSE", "NASDAQ"):
        resp = ExchangeResponse.model_validate(by_name[name])
        assert resp.open_time == "09:30"
        assert resp.close_time == "16:00"
        assert resp.extended_open_time == "21:00"
        assert resp.extended_close_time == "20:00"
