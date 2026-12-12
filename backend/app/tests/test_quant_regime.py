import numpy as np

from app.services.quant import compute_market_regime_intelligence, compute_quant_regime_bundle


def test_quant_regime_insufficient_or_constant_prices():
    res_short = compute_quant_regime_bundle([100.0 + i for i in range(20)])
    assert res_short["available"] is False

    res_flat = compute_quant_regime_bundle([100.0] * 50)
    assert res_flat["available"] is False


def test_quant_regime_mean_reverting_series_detects_stationarity_and_half_life():
    rng = np.random.default_rng(11)
    # Ornstein-Uhlenbeck-like log-price around log(100)
    log_p = np.zeros(200)
    log_p[0] = np.log(100.0)
    mu = np.log(100.0)
    for t in range(1, 200):
        log_p[t] = log_p[t - 1] + 0.15 * (mu - log_p[t - 1]) + rng.normal(0.0, 0.01)
    prices = np.exp(log_p)

    res = compute_quant_regime_bundle(prices)
    assert res["available"] is True
    assert res["n_bars"] == 200
    assert res["adf"] is not None
    assert res["adf"]["stationary_5pct"] is True
    assert res["mean_reversion_half_life_bars"] is not None
    assert 1.0 <= res["mean_reversion_half_life_bars"] <= 15.0
    assert res["garch"]["vol_1d_annual"] > 0
    assert res["garch"]["vol_5d_annual"] > 0


def test_quant_regime_hmm_detects_two_volatility_regimes():
    rng = np.random.default_rng(99)
    # 100 bars calm growth + 100 bars stressed drawdown
    r1 = rng.normal(0.001, 0.005, size=100)
    r2 = rng.normal(-0.003, 0.025, size=100)
    returns = np.concatenate([r1, r2])
    prices = 100.0 * np.exp(np.cumsum(returns))

    res = compute_quant_regime_bundle(prices)
    assert res["available"] is True
    hmm = res["hmm"]
    assert hmm is not None
    assert len(hmm["states"]) == 2
    assert hmm["current_regime"] in ("bearish_or_defensive", "bullish_or_growth")
    assert 0.0 <= hmm["current_prob"] <= 1.0
    probs_sum = sum(s["current_prob"] for s in hmm["states"])
    assert abs(probs_sum - 1.0) < 1e-3


def test_unified_market_regime_intelligence_seam():
    import pandas as pd

    rng = np.random.default_rng(5)
    prices = 100.0 * np.exp(np.cumsum(rng.normal(0.0005, 0.01, size=140)))
    df = pd.DataFrame({"Close": prices, "High": prices * 1.01, "Low": prices * 0.99})

    cyc, quant_reg = compute_market_regime_intelligence(df)
    assert cyc["available"] is True
    assert "hurst_exponent" in cyc
    assert quant_reg["available"] is True
    assert quant_reg["n_bars"] == 140
    assert quant_reg["hmm"] is not None
    assert quant_reg["garch"] is not None

    cyc_empty, quant_empty = compute_market_regime_intelligence(pd.DataFrame())
    assert cyc_empty["available"] is False
    assert quant_empty["available"] is False
