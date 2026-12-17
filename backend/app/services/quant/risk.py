"""Quantitative risk, statistical validation, and portfolio covariance engine.

Selectively adapted under the MIT License from 51bodila/quant-trading-math (qtmath v1.2.0):
- Level 2 (Statistics): Sharpe t-stat, Lo (2002) autocorrelation-adjusted t-stat, p-value
- Level 3 (Linear Algebra): Ledoit-Wolf (2004) covariance shrinkage, min-variance weights, conditioning
- Level 4 (Optimization): Volatility drag
- Level 8 (Portfolio & Risk): Sharpe, CAPM Beta/Alpha, Kelly criterion, VaR/ES, Max Drawdown
- Level 10 & check.py: Probabilistic Sharpe Ratio (PSR), Deflated Sharpe Ratio (DSR), MinTRL
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import math
from typing import Any, Optional, Sequence

import numpy as np
from scipy import stats

EULER_GAMMA = 0.5772156649015329
REAL_PROB = 0.975
PROMISING_PROB = 0.80
MIN_OBS = 60
SIGNIFICANCE = 0.05


@dataclass
class StrategyHealthMetrics:
    """Statistical health, tail risk, and sizing metrics for a return series."""

    n_obs: int
    n_trials: int
    ann_return: float
    cagr: float
    ann_vol: float
    sharpe: float
    sharpe_t_stat: float
    sharpe_t_stat_autocorr: float
    sharpe_p_value: float
    psr: float
    dsr: Optional[float]
    min_track_record: Optional[float]
    max_drawdown: float
    longest_drawdown_periods: int
    confidence: float
    parametric_var: float
    historical_var: float
    parametric_es: float
    historical_es: float
    skew: float
    kurtosis: float
    kelly_full: float
    kelly_half: float
    verdict: str
    reasons: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class PortfolioRiskMetrics:
    """Covariance-aware portfolio volatility, diversification, and benchmark metrics."""

    n_obs: int
    n_assets: int
    portfolio_vol_annual: float
    weighted_avg_asset_vol_annual: float
    diversification_ratio: float
    volatility_drag: float
    shrinkage_delta: float
    condition_number: Optional[float]
    min_variance_weights: Optional[list[float]]
    beta: Optional[float]
    alpha: Optional[float]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def returns_from_values(values: Sequence[float]) -> list[float]:
    """Compute simple periodic returns from a sequence of positive portfolio values."""
    if len(values) < 2:
        return []
    out: list[float] = []
    for prev, curr in zip(values[:-1], values[1:]):
        if prev > 0 and math.isfinite(prev) and math.isfinite(curr):
            out.append((curr / prev) - 1.0)
    return out


def _sharpe_t_stat_autocorr(r: np.ndarray, max_lag: Optional[int] = None) -> float:
    """Sharpe t-stat with Lo (2002) Bartlett-weighted autocorrelation adjustment."""
    n = r.size
    sd = float(r.std(ddof=1))
    if n < 3 or sd == 0.0:
        return 0.0
    q = int(n ** (1.0 / 3.0)) if max_lag is None else int(max_lag)
    q = max(0, min(q, n - 1))
    d = r - r.mean()
    denom = float(d @ d)
    if denom <= 0.0:
        return 0.0
    acc = 0.0
    for k in range(1, q + 1):
        rho = float(d[k:] @ d[:-k]) / denom
        acc += (1.0 - k / (q + 1.0)) * rho
    eta = math.sqrt(max(1.0 + 2.0 * acc, 1e-12))
    return float(r.mean() / sd * math.sqrt(n) / eta)


def _expected_max_sharpe(n_trials: int, sr_std: float) -> float:
    if n_trials <= 1:
        return 0.0
    a = stats.norm.ppf(1.0 - 1.0 / n_trials)
    b = stats.norm.ppf(1.0 - 1.0 / (n_trials * math.e))
    return float(sr_std * ((1.0 - EULER_GAMMA) * a + EULER_GAMMA * b))


def _probabilistic_sharpe_ratio(
    sr: float, sr_benchmark: float, n_obs: int, skew: float = 0.0, kurtosis: float = 3.0
) -> float:
    if n_obs < 2:
        raise ValueError("n_obs must be at least 2")
    var = 1.0 - skew * sr + (kurtosis - 1.0) / 4.0 * sr**2
    if var <= 0.0:
        raise ValueError("invalid skew/kurtosis for this Sharpe")
    z = (sr - sr_benchmark) * math.sqrt(n_obs - 1) / math.sqrt(var)
    return float(stats.norm.cdf(z))


def _min_track_record_length(
    sr: float,
    sr_benchmark: float,
    skew: float = 0.0,
    kurtosis: float = 3.0,
    confidence: float = 0.95,
) -> Optional[float]:
    if sr <= sr_benchmark:
        return None
    var = 1.0 - skew * sr + (kurtosis - 1.0) / 4.0 * sr**2
    if var <= 0.0:
        return None
    z = float(stats.norm.ppf(confidence))
    return float(1.0 + var * (z / (sr - sr_benchmark)) ** 2)


def _drawdown_stats(r: np.ndarray) -> tuple[float, int]:
    """Max drawdown (positive fraction) and longest time under water (periods)."""
    log_equity = np.concatenate([[0.0], np.cumsum(np.log1p(r))])
    log_peaks = np.maximum.accumulate(log_equity)
    dd = 1.0 - np.exp(log_equity - log_peaks)
    mdd = float(np.max(dd))
    longest = run = 0
    for le, lp in zip(log_equity[1:], log_peaks[1:]):
        run = run + 1 if le < lp else 0
        longest = max(longest, run)
    return mdd, int(longest)


def _ledoit_wolf_covariance(returns: np.ndarray) -> tuple[np.ndarray, float]:
    """Ledoit-Wolf (2004) shrinkage toward scaled identity target."""
    t, n = returns.shape
    x = returns - returns.mean(axis=0)
    s = (x.T @ x) / t
    mu = float(np.trace(s) / n)
    d2 = float(np.sum((s - mu * np.eye(n)) ** 2) / n)
    x2 = x**2
    b2 = float((np.sum(x2.T @ x2) / t - np.sum(s**2)) / (n * t))
    b2 = min(b2, d2)
    delta = 1.0 if d2 <= 0.0 else float(np.clip(b2 / d2, 0.0, 1.0))
    target = np.eye(n) * mu
    shrunk = delta * target + (1.0 - delta) * s
    return shrunk, delta


def evaluate_strategy_health(
    returns: Sequence[float],
    periods_per_year: float = 252.0,
    n_trials: int = 1,
    trials_sharpe_std: Optional[float] = None,
    risk_free: float = 0.0,
    confidence: float = 0.95,
) -> Optional[StrategyHealthMetrics]:
    """Evaluate statistical edge, drawdown, tail risk, and Kelly sizing on a return series.

    Returns None when the series has fewer than 10 finite observations, zero volatility,
    or a -100% (or worse) single-period loss that breaks compounding.
    """
    r = np.asarray(returns, dtype=float)
    if r.ndim != 1 or r.size < 10:
        return None
    if not np.all(np.isfinite(r)) or np.any(r <= -1.0):
        return None
    if periods_per_year <= 0 or n_trials < 1 or not (0.0 < confidence < 1.0):
        return None

    n = int(r.size)
    ppy = float(periods_per_year)
    sd = float(np.std(r, ddof=1))
    if np.ptp(r) == 0.0 or sd <= 0.0:
        return None

    rf_p = risk_free / ppy
    sr_p = float((np.mean(r) - rf_p) / sd)
    sr_a = float(sr_p * math.sqrt(ppy))
    t_stat = float(sr_p * math.sqrt(n))
    t_autocorr = _sharpe_t_stat_autocorr(r)
    p_val = float(2.0 * stats.norm.sf(abs(t_stat)))

    skew_raw = float(stats.skew(r, bias=False)) if n > 2 else 0.0
    kurt_raw = float(stats.kurtosis(r, fisher=False, bias=False)) if n > 3 else 3.0
    skew = skew_raw if math.isfinite(skew_raw) else 0.0
    kurt = kurt_raw if math.isfinite(kurt_raw) else 3.0

    def _safe_psr(bench: float) -> float:
        try:
            return _probabilistic_sharpe_ratio(sr_p, bench, n, skew, kurt)
        except ValueError:
            return _probabilistic_sharpe_ratio(sr_p, bench, n)

    psr = _safe_psr(0.0)
    dsr: Optional[float] = None
    sr0_a = 0.0
    if n_trials > 1:
        sd_p = (
            1.0 / math.sqrt(n - 1)
            if trials_sharpe_std is None
            else trials_sharpe_std / math.sqrt(ppy)
        )
        sr0_p = _expected_max_sharpe(n_trials, sd_p)
        sr0_a = float(sr0_p * math.sqrt(ppy))
        try:
            dsr = _probabilistic_sharpe_ratio(sr_p, sr0_p, n, skew, kurt)
        except ValueError:
            dsr = _probabilistic_sharpe_ratio(sr_p, sr0_p, n)
        bench_p = sr0_p
    else:
        bench_p = 0.0

    mintrl = _min_track_record_length(sr_p, bench_p, skew, kurt, confidence)
    mdd, dd_len = _drawdown_stats(r)

    z = float(stats.norm.ppf(confidence))
    hist_var = float(max(0.0, -np.quantile(r, 1.0 - confidence)))
    tail = r[r <= -hist_var] if hist_var > 0.0 else r[:0]
    hist_es = float(-tail.mean()) if tail.size else hist_var
    par_var = float(z * sd)
    par_es = float(sd * stats.norm.pdf(z) / (1.0 - confidence))

    mu_a = float(np.mean(r) * ppy)
    vol_a = float(sd * math.sqrt(ppy))
    kelly = float((mu_a - risk_free) / (vol_a**2)) if vol_a > 0 else 0.0
    log_cagr = float(np.mean(np.log1p(r))) * ppy
    if not math.isfinite(log_cagr) or log_cagr > 700.0:
        return None
    cagr = math.expm1(log_cagr)

    gate = dsr if dsr is not None else psr
    if (
        sr_p > 0
        and psr >= REAL_PROB
        and gate >= REAL_PROB
        and n >= MIN_OBS
        and mintrl is not None
        and mintrl <= n
    ):
        verdict = "edge looks real"
    elif sr_p > 0 and gate >= PROMISING_PROB:
        verdict = "promising but unproven"
    else:
        verdict = "no evidence of edge"

    reasons: list[str] = []
    if sr_p < 0 and p_val < SIGNIFICANCE:
        reasons.append(f"Sharpe {sr_a:.2f} is significantly negative (t={t_stat:.2f}, p={p_val:.3f}).")
    else:
        p1 = float(stats.norm.sf(t_stat))
        sig_label = "is" if p1 < SIGNIFICANCE else "is not"
        reasons.append(
            f"Sharpe {sr_a:.2f} {sig_label} significant at {SIGNIFICANCE:.0%} "
            f"(t={t_stat:.2f}, Lo-adjusted t={t_autocorr:.2f}, one-sided p={p1:.3f})."
        )
    reasons.append(f"Probabilistic Sharpe Ratio: {psr:.1%} (threshold {REAL_PROB:.1%}).")
    if dsr is not None:
        reasons.append(
            f"Deflated Sharpe Ratio after {n_trials} trials (benchmark {sr0_a:.2f}): {dsr:.1%}."
        )
    if n < MIN_OBS:
        reasons.append(f"Sample size {n} is below minimum {MIN_OBS} observations.")
    if mintrl is not None and mintrl > n:
        reasons.append(f"Minimum track record needed: {mintrl:.0f} periods (current {n}).")
    reasons.append(f"Max drawdown {mdd:.1%}; longest time under water {dd_len} periods.")
    if kurt > 5.0 or skew < -1.0:
        reasons.append(
            f"Fat left tail (skew {skew:.2f}, kurtosis {kurt:.1f}): "
            f"parametric VaR {par_var:.1%} understates historical VaR {hist_var:.1%}."
        )
    if kelly <= 0.0:
        reasons.append("Kelly leverage is <= 0: mean excess return does not justify risk.")
    else:
        reasons.append(f"Full Kelly {kelly:.2f}x; half-Kelly ceiling {kelly / 2.0:.2f}x.")

    return StrategyHealthMetrics(
        n_obs=n,
        n_trials=n_trials,
        ann_return=round(mu_a, 6),
        cagr=round(cagr, 6),
        ann_vol=round(vol_a, 6),
        sharpe=round(sr_a, 4),
        sharpe_t_stat=round(t_stat, 4),
        sharpe_t_stat_autocorr=round(t_autocorr, 4),
        sharpe_p_value=round(p_val, 6),
        psr=round(psr, 6),
        dsr=round(dsr, 6) if dsr is not None else None,
        min_track_record=round(mintrl, 2) if mintrl is not None else None,
        max_drawdown=round(mdd, 6),
        longest_drawdown_periods=dd_len,
        confidence=confidence,
        parametric_var=round(par_var, 6),
        historical_var=round(hist_var, 6),
        parametric_es=round(par_es, 6),
        historical_es=round(hist_es, 6),
        skew=round(skew, 4),
        kurtosis=round(kurt, 4),
        kelly_full=round(kelly, 4),
        kelly_half=round(kelly / 2.0, 4),
        verdict=verdict,
        reasons=reasons,
    )


def compute_portfolio_risk(
    returns_matrix: Sequence[Sequence[float]] | np.ndarray,
    weights: Sequence[float] | np.ndarray,
    benchmark_returns: Optional[Sequence[float]] = None,
    periods_per_year: float = 252.0,
    risk_free: float = 0.0,
) -> Optional[PortfolioRiskMetrics]:
    """Compute shrunk-covariance portfolio volatility, diversification ratio, and CAPM Beta/Alpha.

    returns_matrix: shape (T, N) where T >= 5 observations and N >= 1 assets.
    weights: shape (N,), normalized internally if sum != 0.
    """
    r = np.asarray(returns_matrix, dtype=float)
    w = np.asarray(weights, dtype=float).ravel()
    if r.ndim != 2 or r.shape[0] < 5 or r.shape[1] < 1:
        return None
    if w.size != r.shape[1]:
        return None
    if not (np.all(np.isfinite(r)) and np.all(np.isfinite(w))):
        return None
    w_sum = float(np.sum(w))
    if w_sum == 0.0:
        return None
    w = w / w_sum

    sigma_shrunk, delta = _ledoit_wolf_covariance(r)
    port_var_p = max(float(w @ sigma_shrunk @ w), 0.0)
    port_vol_a = float(math.sqrt(port_var_p * periods_per_year))

    asset_vols_a = np.sqrt(np.maximum(np.diag(sigma_shrunk), 0.0) * periods_per_year)
    weighted_avg_vol = float(np.sum(np.abs(w) * asset_vols_a))
    div_ratio = float(weighted_avg_vol / port_vol_a) if port_vol_a > 0 else 1.0

    lam = np.linalg.eigvalsh(sigma_shrunk)
    lo, hi = float(lam.min()), float(lam.max())
    cond: Optional[float] = None
    min_var_w: Optional[list[float]] = None
    if hi > 0 and lo > 1e-12 * hi:
        cond = round(hi / lo, 2)
        try:
            raw = np.linalg.solve(sigma_shrunk, np.ones(r.shape[1]))
            raw = raw / raw.sum()
            min_var_w = [round(float(v), 6) for v in raw]
        except np.linalg.LinAlgError:
            min_var_w = None

    vol_drag = float(0.5 * (port_vol_a**2))

    beta_val: Optional[float] = None
    alpha_val: Optional[float] = None
    if benchmark_returns is not None:
        bm = np.asarray(benchmark_returns, dtype=float).ravel()
        if bm.size == r.shape[0] and np.all(np.isfinite(bm)):
            var_m = float(np.var(bm, ddof=1))
            if var_m > 0:
                port_ret_series = r @ w
                beta_raw = float(np.cov(port_ret_series, bm, ddof=1)[0, 1] / var_m)
                beta_val = round(beta_raw, 4)
                port_ann = float(np.mean(port_ret_series) * periods_per_year)
                bm_ann = float(np.mean(bm) * periods_per_year)
                alpha_val = round(port_ann - (risk_free + beta_raw * (bm_ann - risk_free)), 6)

    return PortfolioRiskMetrics(
        n_obs=int(r.shape[0]),
        n_assets=int(r.shape[1]),
        portfolio_vol_annual=round(port_vol_a, 6),
        weighted_avg_asset_vol_annual=round(weighted_avg_vol, 6),
        diversification_ratio=round(div_ratio, 4),
        volatility_drag=round(vol_drag, 6),
        shrinkage_delta=round(delta, 4),
        condition_number=cond,
        min_variance_weights=min_var_w,
        beta=beta_val,
        alpha=alpha_val,
    )
