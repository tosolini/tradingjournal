"""Time-series stationarity, GARCH(1,1) volatility forecasting, and Gaussian HMM regime detection.

Selectively adapted under the MIT License from 51bodila/quant-trading-math (qtmath v1.2.0):
- Level 5 (Time Series): ADF test, mean-reversion half-life, GARCH(1,1) likelihood & forecast
- Level 10 (Research & ML): Gaussian HMM Baum-Welch fit, causal forward filter, expected duration
"""
from __future__ import annotations

import math
from typing import Any, Optional, Sequence

import numpy as np
from scipy import optimize

_ADF_CRIT = {"1%": -3.43, "5%": -2.86, "10%": -2.57}


def _adf_test(y: np.ndarray, lags: int = 1) -> Optional[dict[str, Any]]:
    """Augmented Dickey-Fuller test with constant (no trend)."""
    if y.size < max(15, lags + 8):
        return None
    dy = np.diff(y)
    n = dy.size - lags
    if n < lags + 5:
        return None
    target = dy[lags:]
    cols = [np.ones(n), y[lags : lags + n]]
    for i in range(1, lags + 1):
        cols.append(dy[lags - i : lags - i + n])
    design = np.column_stack(cols)
    try:
        beta, *_ = np.linalg.lstsq(design, target, rcond=None)
        resid = target - design @ beta
        dof = n - design.shape[1]
        if dof <= 0:
            return None
        s2 = float(resid @ resid) / dof
        cov = s2 * np.linalg.inv(design.T @ design)
        se = math.sqrt(max(float(cov[1, 1]), 0.0))
        if se <= 0.0:
            return None
        stat = float(beta[1] / se)
    except np.linalg.LinAlgError:
        return None
    return {
        "stat": round(stat, 4),
        "crit_5pct": _ADF_CRIT["5%"],
        "stationary_5pct": bool(stat < _ADF_CRIT["5%"]),
    }


def _half_life_bars(y: np.ndarray) -> Optional[float]:
    """Estimate mean-reversion half-life in bars; returns None if not reverting."""
    if y.size < 10:
        return None
    dy = np.diff(y)
    lag = y[:-1]
    var_lag = float(np.var(lag))
    if var_lag <= 0.0:
        return None
    lam = float(np.cov(dy, lag, bias=True)[0, 1] / var_lag)
    if not (-2.0 < lam < 0.0):
        return None
    if lam == -1.0:
        return 0.0
    hl = math.log(2.0) / -math.log(abs(1.0 + lam))
    return round(hl, 2) if math.isfinite(hl) else None


def _fit_garch_11(
    returns: np.ndarray, periods_per_year: float
) -> dict[str, Optional[float]]:
    """Fit GARCH(1,1) on demeaned returns and forecast 1-day & 5-day annualized volatility."""
    r = returns - np.mean(returns)
    sample_var = float(np.var(r))
    if sample_var <= 1e-14 or r.size < 20:
        vol_a = math.sqrt(max(sample_var, 0.0) * periods_per_year)
        return {
            "vol_1d_annual": round(vol_a, 6),
            "vol_5d_annual": round(vol_a, 6),
            "long_run_vol_annual": round(vol_a, 6),
            "persistence": None,
        }

    # Scale returns by 100 for numerical stability during L-BFGS-B optimization
    r_scaled = r * 100.0
    v0 = float(np.var(r_scaled))

    def neg_loglik(params: np.ndarray) -> float:
        omega, alpha, beta = float(params[0]), float(params[1]), float(params[2])
        if omega <= 1e-10 or alpha < 0.0 or beta < 0.0 or alpha + beta >= 0.999:
            return 1e12
        v = np.empty(r_scaled.size)
        v[0] = v0
        for t in range(1, r_scaled.size):
            v[t] = omega + alpha * (r_scaled[t - 1] ** 2) + beta * v[t - 1]
        if np.any(v <= 1e-12):
            return 1e12
        return float(0.5 * np.sum(np.log(2.0 * np.pi * v) + (r_scaled**2) / v))

    init = np.array([0.05 * v0, 0.08, 0.87])
    bounds = [(1e-8, 10.0 * v0), (1e-4, 0.95), (1e-4, 0.98)]
    res = optimize.minimize(neg_loglik, init, method="L-BFGS-B", bounds=bounds)

    if res.success and float(res.x[1] + res.x[2]) < 0.999:
        omega, alpha, beta = float(res.x[0]), float(res.x[1]), float(res.x[2])
    else:
        omega, alpha, beta = 0.05 * v0, 0.08, 0.87

    v_path = np.empty(r_scaled.size)
    v_path[0] = v0
    for t in range(1, r_scaled.size):
        v_path[t] = omega + alpha * (r_scaled[t - 1] ** 2) + beta * v_path[t - 1]

    var_next_scaled = omega + alpha * float(r_scaled[-1] ** 2) + beta * float(v_path[-1])
    long_run_scaled = omega / max(1.0 - alpha - beta, 1e-6)
    ab = alpha + beta
    var_5d_scaled = long_run_scaled + (ab**4) * (var_next_scaled - long_run_scaled)

    scale_back = 1e-4  # undo (100)^2
    vol_1d = math.sqrt(max(var_next_scaled * scale_back, 0.0) * periods_per_year)
    vol_5d = math.sqrt(max(var_5d_scaled * scale_back, 0.0) * periods_per_year)
    vol_lr = math.sqrt(max(long_run_scaled * scale_back, 0.0) * periods_per_year)

    return {
        "vol_1d_annual": round(vol_1d, 6),
        "vol_5d_annual": round(vol_5d, 6),
        "long_run_vol_annual": round(vol_lr, 6),
        "persistence": round(ab, 4),
    }


def _gauss(x: np.ndarray, mu: np.ndarray, sigma: np.ndarray) -> np.ndarray:
    return np.exp(-0.5 * ((x[:, None] - mu[None, :]) / sigma[None, :]) ** 2) / (
        sigma[None, :] * np.sqrt(2.0 * np.pi)
    )


def _fit_and_filter_hmm(
    returns: np.ndarray, periods_per_year: float, n_states: int = 2, n_iter: int = 60
) -> Optional[dict[str, Any]]:
    """Fit a 2-state Gaussian HMM via Baum-Welch and run a causal forward filter."""
    if returns.size < 30 or float(np.std(returns)) <= 1e-12:
        return None
    k = n_states
    rng = np.random.default_rng(0)
    qs = np.quantile(returns, (np.arange(k) + 0.5) / k)
    mu = qs + rng.normal(0.0, float(returns.std()) * 0.01, k)
    sd = np.full(k, float(returns.std()))
    P = np.full((k, k), 0.1 / (k - 1)) + np.eye(k) * (0.9 - 0.1 / (k - 1))
    pi0 = np.full(k, 1.0 / k)
    n = returns.size
    ll_old = -np.inf

    for _ in range(n_iter):
        lik = np.maximum(_gauss(returns, mu, sd), 1e-300)
        alpha = np.empty((n, k))
        c = np.empty(n)
        a = pi0 * lik[0]
        c[0] = max(float(a.sum()), 1e-300)
        alpha[0] = a / c[0]
        for t in range(1, n):
            a = (alpha[t - 1] @ P) * lik[t]
            c[t] = max(float(a.sum()), 1e-300)
            alpha[t] = a / c[t]
        beta = np.ones((n, k))
        for t in range(n - 2, -1, -1):
            beta[t] = (P @ (lik[t + 1] * beta[t + 1])) / c[t + 1]
        gamma = alpha * beta
        gamma /= np.maximum(gamma.sum(axis=1, keepdims=True), 1e-300)
        xi = np.zeros((k, k))
        for t in range(n - 1):
            m = alpha[t][:, None] * P * (lik[t + 1] * beta[t + 1])[None, :]
            s_m = float(m.sum())
            if s_m > 0:
                xi += m / s_m
        pi0 = gamma[0]
        row_sums = np.maximum(xi.sum(axis=1, keepdims=True), 1e-300)
        P = xi / row_sums
        w = np.maximum(gamma.sum(axis=0), 1e-12)
        mu = (gamma * returns[:, None]).sum(axis=0) / w
        sd = np.sqrt((gamma * (returns[:, None] - mu[None, :]) ** 2).sum(axis=0) / w)
        sd = np.maximum(sd, 1e-6)
        ll = float(np.log(c).sum())
        if abs(ll - ll_old) < 1e-6:
            break
        ll_old = ll

    order = np.argsort(mu)
    P = P[np.ix_(order, order)]
    mu = mu[order]
    sd = sd[order]

    # Causal forward filter using stationary prior
    eigvals, eigvecs = np.linalg.eig(P.T)
    stat_pi = np.abs(np.real(eigvecs[:, np.argmin(np.abs(eigvals - 1.0))]))
    pi_sum = float(stat_pi.sum())
    prior = (
        stat_pi / pi_sum
        if pi_sum > 0.0 and np.all(np.isfinite(stat_pi))
        else np.full(k, 1.0 / k)
    )
    lik_all = np.maximum(_gauss(returns, mu, sd), 1e-300)
    post = prior
    for t in range(n):
        p_t = prior * lik_all[t]
        s_p = float(p_t.sum())
        post = p_t / s_p if s_p > 0 else np.full(k, 1.0 / k)
        prior = post @ P

    labels = ["bearish_or_defensive", "bullish_or_growth"] if k == 2 else [f"state_{i}" for i in range(k)]
    diag = np.diag(P)
    states_info = []
    for i in range(k):
        dur = float(1.0 / (1.0 - diag[i])) if diag[i] < 1.0 else None
        states_info.append(
            {
                "state": i,
                "label": labels[i],
                "mean_daily_return": round(float(mu[i]), 6),
                "vol_annual": round(float(sd[i] * math.sqrt(periods_per_year)), 6),
                "expected_duration_bars": round(dur, 1) if dur is not None else None,
                "current_prob": round(float(post[i]), 4),
            }
        )

    dom_idx = int(np.argmax(post))
    return {
        "current_regime": labels[dom_idx],
        "current_prob": round(float(post[dom_idx]), 4),
        "states": states_info,
    }


def compute_quant_regime_bundle(
    prices: Sequence[float] | np.ndarray, periods_per_year: float = 252.0
) -> dict[str, Any]:
    """Compute ADF stationarity, half-life, GARCH(1,1) vol forecast, and 2-state HMM regime."""
    p = np.asarray(prices, dtype=float).ravel()
    p = p[np.isfinite(p) & (p > 0.0)]
    if p.size < 30 or float(np.std(p)) <= 1e-12:
        return {"available": False, "error": "Insufficient valid price history (need >= 30 bars)"}

    log_p = np.log(p)
    log_ret = np.diff(log_p)
    if log_ret.size < 20 or float(np.std(log_ret)) <= 1e-12:
        return {"available": False, "error": "Zero return variance"}

    adf = _adf_test(log_p, lags=1)
    hl = _half_life_bars(log_p)
    garch = _fit_garch_11(log_ret, periods_per_year=periods_per_year)
    hmm = _fit_and_filter_hmm(log_ret, periods_per_year=periods_per_year, n_states=2)

    return {
        "available": True,
        "n_bars": int(p.size),
        "adf": adf,
        "mean_reversion_half_life_bars": hl,
        "garch": garch,
        "hmm": hmm,
    }


def compute_market_regime_intelligence(
    ohlcv: Any, periods_per_year: float = 252.0
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Unified seam combining Hurst/FFT cyclical analysis with ADF, GARCH(1,1), and HMM regime detection."""
    from app.services.analysis.cyclical import compute_cyclical_bundle

    cyclical_data = compute_cyclical_bundle(ohlcv)
    if ohlcv is not None and not getattr(ohlcv, "empty", True) and "Close" in ohlcv.columns:
        quant_regime_data = compute_quant_regime_bundle(
            ohlcv["Close"].to_numpy(), periods_per_year=periods_per_year
        )
    else:
        quant_regime_data = {"available": False, "error": "Insufficient historical data"}
    return cyclical_data, quant_regime_data
