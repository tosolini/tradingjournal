import math

import numpy as np

from app.services.quant import (
    compute_portfolio_risk,
    evaluate_strategy_health,
    returns_from_values,
)


def test_returns_from_values_handles_edge_cases():
    assert returns_from_values([]) == []
    assert returns_from_values([100.0]) == []
    res = returns_from_values([100.0, 110.0, 99.0])
    assert len(res) == 2
    assert math.isclose(res[0], 0.10, rel_tol=1e-9)
    assert math.isclose(res[1], -0.10, rel_tol=1e-9)


def test_evaluate_strategy_health_edge_cases_return_none():
    assert evaluate_strategy_health([0.01] * 9) is None
    assert evaluate_strategy_health([0.0] * 20) is None
    assert evaluate_strategy_health([0.01, float("nan")] + [0.01] * 10) is None
    assert evaluate_strategy_health([0.01] * 10 + [-1.0]) is None
    # Extreme returns that would overflow np.prod(1 + r) must stay finite or return None
    long_extreme = evaluate_strategy_health([5.0, 6.0] * 200, periods_per_year=252.0)
    assert long_extreme is not None
    assert math.isfinite(long_extreme.cagr) and math.isfinite(long_extreme.max_drawdown)
    assert evaluate_strategy_health([20.0, 21.0] * 10, periods_per_year=252.0) is None


def test_evaluate_strategy_health_positive_edge_and_deflation():
    rng = np.random.default_rng(42)
    returns = rng.normal(loc=0.002, scale=0.01, size=252)

    single = evaluate_strategy_health(returns, periods_per_year=252.0, n_trials=1)
    assert single is not None
    assert single.n_obs == 252
    assert single.sharpe > 0
    assert single.psr > 0.90
    assert single.dsr is None
    assert math.isclose(single.kelly_half, single.kelly_full / 2.0, abs_tol=1e-4)
    assert single.max_drawdown >= 0.0
    assert single.verdict in ("promising but unproven", "edge looks real")

    multi = evaluate_strategy_health(returns, periods_per_year=252.0, n_trials=50)
    assert multi is not None
    assert multi.dsr is not None
    assert multi.dsr < multi.psr


def test_evaluate_strategy_health_no_edge_on_negative_drift():
    rng = np.random.default_rng(7)
    returns = rng.normal(loc=-0.002, scale=0.015, size=80)
    res = evaluate_strategy_health(returns)
    assert res is not None
    assert res.verdict == "no evidence of edge"
    assert res.kelly_full <= 0.0


def test_evaluate_strategy_health_lo_autocorr_reduces_inflated_t_stat():
    # Smooth trending series has positive autocorrelation -> Lo t-stat < naive t-stat
    returns = 0.005 + 0.01 * np.sin(np.arange(80) / 3.0)
    res = evaluate_strategy_health(returns)
    assert res is not None
    assert res.sharpe_t_stat_autocorr < res.sharpe_t_stat


def test_compute_portfolio_risk_diversification_and_capm():
    rng = np.random.default_rng(123)
    market = rng.normal(0.0005, 0.01, size=100)
    # Asset 1 has ~2x market + noise, Asset 2 has negative/low correlation noise
    a1 = 2.0 * market + rng.normal(0.0, 0.003, size=100)
    a2 = -0.5 * market + rng.normal(0.0, 0.012, size=100)
    mat = np.column_stack([a1, a2])

    res = compute_portfolio_risk(mat, [0.5, 0.5], benchmark_returns=market)
    assert res is not None
    assert res.n_obs == 100
    assert res.n_assets == 2
    assert res.diversification_ratio > 1.0
    assert res.portfolio_vol_annual < res.weighted_avg_asset_vol_annual
    assert 0.0 <= res.shrinkage_delta <= 1.0
    assert res.min_variance_weights is not None
    assert math.isclose(sum(res.min_variance_weights), 1.0, rel_tol=1e-4)
    assert res.beta is not None
    assert math.isclose(res.beta, 0.75, abs_tol=0.15)


def test_compute_portfolio_risk_invalid_inputs_return_none():
    assert compute_portfolio_risk([[0.01, 0.02]] * 4, [0.5, 0.5]) is None
    assert compute_portfolio_risk([[0.01, 0.02]] * 10, [0.5]) is None
    assert compute_portfolio_risk([[0.01, 0.02]] * 10, [0.0, 0.0]) is None


def test_get_portfolio_risk_metrics_from_snapshots(db, monkeypatch):
    from datetime import date, timedelta
    from decimal import Decimal
    from app.models import Account, Asset, Holding, PositionDailySnapshot, User
    from app.security import hash_password
    from app.services.portfolio import get_portfolio_risk_metrics

    monkeypatch.setattr("app.services.portfolio.get_current_price", lambda sym, ex: Decimal("105"))

    user = User(
        email="risk@example.com",
        username="riskuser",
        hashed_password=hash_password("Password123!"),
        role="user",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    acc = Account(name="Main", user_id=user.id, base_currency="EUR")
    a1 = Asset(user_id=user.id, symbol="VWCE.DE", name="VWCE", instrument_type="etf", currency="EUR")
    a2 = Asset(user_id=user.id, symbol="AGGH.DE", name="AGGH", instrument_type="etf", currency="EUR")
    db.add_all([acc, a1, a2])
    db.commit()
    db.refresh(acc)
    db.refresh(a1)
    db.refresh(a2)

    h1 = Holding(user_id=user.id, account_id=acc.id, asset_id=a1.id, quantity=Decimal("10"), avg_cost=Decimal("100"), entry_date=date(2026, 1, 1))
    h2 = Holding(user_id=user.id, account_id=acc.id, asset_id=a2.id, quantity=Decimal("10"), avg_cost=Decimal("100"), entry_date=date(2026, 1, 1))
    db.add_all([h1, h2])

    p1 = [100, 102, 101, 104, 103, 106, 105, 108]
    p2 = [100, 99, 100.5, 99.5, 101, 100, 101.5, 101]
    start = date(2026, 1, 2)
    for i in range(len(p1)):
        d = start + timedelta(days=i)
        db.add(PositionDailySnapshot(account_id=acc.id, symbol="VWCE.DE", snapshot_date=d, position_qty=Decimal("10"), close_price=Decimal(str(p1[i])), market_value=Decimal(str(p1[i] * 10)), realized_pnl=Decimal("0"), unrealized_pnl=Decimal("0")))
        db.add(PositionDailySnapshot(account_id=acc.id, symbol="AGGH.DE", snapshot_date=d, position_qty=Decimal("10"), close_price=Decimal(str(p2[i])), market_value=Decimal(str(p2[i] * 10)), realized_pnl=Decimal("0"), unrealized_pnl=Decimal("0")))
    db.commit()

    res = get_portfolio_risk_metrics(db, user.id)
    assert res["available"] is True
    assert res["symbols"] == ["AGGH.DE", "VWCE.DE"]
    assert math.isclose(sum(res["weights"]), 1.0, rel_tol=1e-4)
    assert res["risk"]["n_obs"] == 7
    assert res["risk"]["diversification_ratio"] > 1.0
    assert res["risk"]["portfolio_vol_annual"] > 0.0
