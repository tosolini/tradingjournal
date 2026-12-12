# Dashboard, Performance and Portfolio

This section covers the three analysis views: **Dashboard**, **Performance** and **Portfolio**.

---

## Dashboard

The home page provides a comprehensive, advanced operational summary of your whole trading journal, combining statistical metrics from closed trades, open positions, and investment portfolios.

![Dashboard Overview](/docs/images/dashboard/dashboard-overview.webp)
*Main analytical dashboard featuring profitability Hero KPIs, open positions, tax estimates, and portfolio equity curve.*
### Key figures (Hero KPIs)

- **Total PnL** — sum of realized profit/loss and mark-to-market of open positions
- **Realized PnL** — net profit/loss consolidated from all closed trades and recorded portfolio exits
- **This Week PnL** — cumulative profit/loss since Monday of the current calendar week
- **Unrealized PnL (MTM)** — real-time mark-to-market valuation of currently open positions
- **Win Rate** — percentage of winning closed trades over total closed trades, with wins and losses counts
- **Secondary cards:** Total Trades count, Open Positions, Capital-gain tax estimate, and Minus loss offsets

---

### Notification & Alert Center (Bell Icon)

The top navigation header provides access to the unified **Notification & Alert Center**, consolidating key market and portfolio events in one place:

- **🎯 Trade Take Profit / Stop Loss**: real-time price monitoring that triggers as soon as an active open trade touches or crosses its configured target price or stop loss.
- **💰 Coupons Today**: automated notifications on the exact ex-dividend / coupon distribution day for bonds, BTPs, and dividend ETFs, showing estimated net payout and credited account.
- **⏳ Bond Maturity**: advance countdown notices for bonds reaching natural maturity (customizable window in Settings, default 30 days).
- **⚡ Scouting**: watchlisted trade ideas that hit their entry trigger price.

Each alert card includes an acknowledge checkmark button (**✓**) to mark it as read without altering positions. A **Mark all as read** button in the footer dismisses all active alerts simultaneously. Read status is persistently synced across all user devices via PostgreSQL.

---

### Charts and Analytical Panels

| Panel | Content & Features |
|---|---|
| **Equity curve** | Portfolio value over time (area chart) with an optional dashed cost line.<br>- **Asset class filter**: segmented button group **[ Combined \| Portfolio \| Equities ]** to view all assets combined or isolate long-term holdings (ETFs & bonds) versus stock trading positions (with instantaneous chart and metric badge updates).<br>- **Weekend & closure normalization**: open positions maintain their latest valuation over weekends and market holidays via smart forward-fill, preventing artificial dips to zero or sawtooth distortions.<br>- **Time range selector**: quick presets (**1M / 3M / 6M / 1Y / ALL**) synchronized with the latest available historical series date and featuring continuous auto-fitting (`fitContent`) on container resize. |
| **Outcome donut** | Visual breakdown of wins, losses, and breakeven trades with win rate % in the center; displays Profit Factor, average win, and average loss. |
| **Advanced Stats & Expectancy** | - **Expectancy**: mathematical expected monetary value per closed trade: $(P_w \times \text{Avg Win}) - (P_l \times \text{Avg Loss})$, featuring a dynamic **+ Edge** (green) or **- Edge** (red) indicator.<br>- **Payoff Ratio (W/L)**: ratio of average win to average loss.<br>- **Max Drawdown %**: peak-to-trough decline from the historical all-time high portfolio value.<br>- **Kelly Criterion**: estimated optimal capital allocation fraction based on statistical edge. |
| **Best & Worst Trades** | Side-by-side comparison card showing your all-time greatest winning trade (🏆) and deepest loss (⚠️), including symbol, direction (LONG/SHORT), return %, net PnL, and close date. |
| **Periodic PnL Bar Chart (Month / Week)** | Interactive bar chart with a **[ Month \| Week ]** period switcher:<br>- **Month**: Realized PnL of the last 12 calendar months with operation counts (closed trades and portfolio exits).<br>- **Week**: Realized PnL aggregated by ISO week (e.g., W40, W41, W42).<br>- Interactive mouse hover tooltip highlights exact dates, signed PnL, and operation counts with a glowing border. |
| **All-assets daily PnL** | Daily PnL for the last 30 days covering both trades and portfolio movements, featuring responsive hover details and cumulative total. The series is cash-flow neutral for coupons, bonuses, redemptions, dividends and sales, so proceeds are not treated as market losses. |
| **Asset allocation** | Market value per holding with weight % progress bars and instrument class chips (Stocks, ETFs, Bonds, Funds). |
| **Capital composition** | Donut chart next to asset allocation with total capital in the center and a legend with amounts and percentages.<br>- **Classes**: composition by instrument type (Stocks, Bonds, ETFs, Funds, Crypto).<br>- **Assets**: composition by symbol; assets beyond the top 8 are grouped into **Other**.<br>- Includes portfolio holdings and open trades. |
| **Top trades** | Table highlighting the most significant operations: symbol, side, status, close date, return %, and net PnL. |

The `Updated` timestamp reflects the date of the latest recorded portfolio snapshot. Currency formats follow your locale.

---

## Performance

In-depth analysis of portfolio capital evolution over time, powered by automated daily portfolio snapshots.

- **KPIs:** Portfolio Value, Cumulative PnL, Best Day, Worst Day
- **Equity curve** — portfolio value over time derived from daily snapshots (interactive area chart) with an **Invested / Total wealth** toggle:
  - **Invested**: securities value;
  - **Total wealth**: invested value + cash received from coupons, bonuses, redemptions and sales.
- **Daily PnL bars** — last 30 days of performance with winning day percentage; daily and cumulative PnL are cash-flow neutral and include realized P&L from portfolio exits
- **Monthly calendar grid** — color-coded days (green = profitable, red = loss); click any day to open the day drawer with total value, day PnL, and cumulative returns

> ℹ️ Performance data is populated by the **daily snapshot scheduler** (see Settings → Daily Snapshots). If no historical snapshots exist yet, use the manual recompute buttons (`POST /api/snapshots/recompute` and `/api/snapshots/portfolio/recompute`) to backfill past data.

---

## Portfolio

Track **ETF, bond, government bond and fund** investments separately from active trades, with automated mark-to-market valuations.

- **Market Price vs Cost Basis Chart (Holding Detail)**: On each asset's detail page (`/portfolio/holdings/:id`), the price chart employs a dual-tone **BaselineSeries** with its base level anchored to the average purchase cost (PMC). Fills display green/teal when trading above cost and turn red when trading below, giving immediate visual feedback on performance.

![Portfolio and Fixed Income Management](/docs/images/dashboard/portfolio-holdings.webp)
*Portfolio module with Bonds & Fixed Income tab, net YTM calculations, estimated annual coupon income, and future cash flow calendar.*
- **KPIs:** Total Value, Total Cost, Total Return, Return %
- **Portfolio history** — valuation evolution chart over time
- **Holdings table:** symbol, name, instrument type, quantity, average cost, entry/exit dates, hold duration, **current price** (fetched via Yahoo Finance), market value, return ($) and return %; per-row **edit** and **delete** actions
- **Add / Edit Holding:** linked account, asset instrument, quantity, average cost, entry and exit dates, **purchase fees**

### Multiple tranches

The same asset can have multiple tranches in the same account. The Portfolio groups them and the detail page shows the **aggregated position**: total quantity, cost, market value, return, weighted YTM, coupons and timeline, with a separate table for each tranche.

### Portfolio exits

From the position detail you can record:

- **Full or partial market sale**
- **Maturity redemption** (including final coupon and CUM bonus)
- **Early issuer redemption**

The exit modal shows a preview with cost basis, capital gain/loss, interest/coupons, fees, estimated taxes, net proceeds and realized P&L. The exit:

- reduces the tranche quantity and closes it when it reaches zero;
- records realized P&L and estimated taxes;
- automatically creates cash-ledger entries (`asset_sale`, `bond_redemption`, `coupon`, `bond_bonus`);
- can be undone from the **Recorded exits** section.

For multi-tranche positions, **Sell entire position** records an exit for every active tranche with a single confirmation. The Portfolio **Recorded exits** tab lists all closed operations.

### Automatic maturity

In **Settings → Portfolio** you can enable automatic maturity redemption recording. The daily job closes matured bonds, records the final coupon, CUM bonus and taxes, and updates the portfolio snapshot.

Closed positions are excluded from active totals; realized P&L flows into the Dashboard and the Performance page.

Holdings are automatically incorporated into daily snapshots, the equity curve, and the all-assets daily PnL panel on the Dashboard.


---

## Quantitative Risk & Statistical Edge (Dashboard & Portfolio)

Once your normalized portfolio history reaches at least **10 daily observations**, the Dashboard automatically displays the **Quantitative Risk & Statistical Edge** panel (`backend/app/services/quant/risk.py`):

```mermaid
flowchart LR
    PH["Normalized Return Series<br/>(portfolio_history)"] --> SH["Sharpe & Lo (2002) t-stat"]
    PH --> PSR["PSR / DSR & MinTRL"]
    PH --> DD["Max Drawdown & Underwater Duration"]
    PH --> TAIL["Daily VaR / ES 95% (Historical vs Parametric)"]
    PH --> K["Half-Kelly Ceiling"]
```

- **Annualized Sharpe & Lo (2002) t-stat**: measures volatility-adjusted return; Lo's t-stat adjusts for serial autocorrelation so smooth trends do not inflate statistical significance.
- **Probabilistic Sharpe Ratio (PSR)**: probability that the true Sharpe exceeds zero, accounting for sample skewness and kurtosis. The badge summarizes the verdict as *Edge looks real* ($\text{PSR} \ge 97.5\%$ with $\ge 60$ observations), *Promising (unproven)* ($\text{PSR} \ge 80\%$), or *No evidence of edge*.
- **Max Drawdown & Longest Underwater Period**: largest peak-to-trough drop on the normalized wealth index and longest consecutive run below a prior peak.
- **Daily VaR & Expected Shortfall (95%)**: compares empirical tail loss (*historical*) against Gaussian tail loss (*parametric*).
- **Half-Kelly Ceiling**: recommended leverage/sizing cap ($f^* / 2$) to balance compound growth and drawdown protection.

### Portfolio Risk (Ledoit-Wolf)
On the **Portfolio** page, once open holdings share at least **6 daily snapshot dates**, the **Portfolio Risk (Ledoit-Wolf)** panel displays:
- **Annual Volatility**: shrunk-covariance portfolio volatility compared against the weighted average individual asset volatility.
- **Diversification Ratio**: ratio of weighted average asset volatility to actual portfolio volatility ($> 1.0\text{x}$ indicates diversification benefit).
- **Volatility Drag**: annual compounding drag from variance ($\sigma^2 / 2$).
- **Shrinkage $\delta$ & Condition Number $\kappa$**: Ledoit-Wolf shrinkage intensity toward the scaled identity target and matrix conditioning metric.
