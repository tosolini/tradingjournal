# AI Analysis & Multi-Agent Coaching

The **AI Analysis** module introduces a sophisticated dialectical multi-agent framework inspired by institutional investment research and [TradingAgents](https://github.com/TauricResearch/TradingAgents).

The system does not execute live orders; instead, it acts as an **impartial third-party advisor and personal trading coach**, analyzing your positions from contradictory angles to challenge assumptions and neutralize cognitive biases.

---

## 🏛️ Multi-Agent Architecture & Adversarial Debate

When an analysis is triggered, specialized autonomous agents collaborate and debate in parallel:

```
                  ┌──────────────────────┐
                  │ Market Spot & Quotes │
                  │ OHLCV, Multiples, DB │
                  └──────────┬───────────┘
                             │
       ┌─────────────────────┼─────────────────────┐
       ▼                     ▼                     ▼
┌──────────────┐      ┌──────────────┐      ┌──────────────┐
│  Technical   │      │ Fundamental  │      │   Cyclical   │
│   Analyst    │      │ & Bond Analyst│     │   Analyst    │
│ (RSI, Trend) │      │ (PEG, Margin)│      │(Hurst, FFT)  │
└──────┬───────┘      └──────┬───────┘      └──────┬───────┘
       └─────────────────────┼─────────────────────┘
                             ▼
              ┌─────────────────────────────┐
              │     Adversarial Debate:     │
              │  Bull vs Bear Researcher    │
              └──────────────┬──────────────┘
                             ▼
              ┌─────────────────────────────┐
              │      Lead Researcher        │
              │   (Investment Synthesis)    │
              └──────────────┬──────────────┘
                             ▼
              ┌─────────────────────────────┐
              │    Personal Trading Coach   │
              │  Score (1-10), Actions, Bias│
              └─────────────────────────────┘
```

1. **Level-1 Domain Analysts**:
   - **Technical Analyst**: Computes moving averages (20, 50, 200), Wilder RSI, MACD, Bollinger Bands, ATR, key support, resistance, and trend alignment.
   - **Fundamental / Bond Analyst**: Evaluates equity valuation multiples (P/E, Forward P/E, PEG ratio), operating margins, Free Cash Flow, Wall Street consensus, and analyst price targets; for fixed income, evaluates yield to maturity, coupon schedule, and duration.
   - **Cyclical Analyst**: Calculates the **Hurst Exponent ($H$)** via R/S analysis to identify persistent trend regimes ($H > 0.55$) vs mean-reverting regimes ($H < 0.45$), complemented by FFT spectral harmonic extraction.
2. **Adversarial Debate (Bull vs Bear)**:
   - **Bull Researcher**: Pinpoints growth catalysts, earnings expansion, and operational edge.
   - **Bear Researcher**: Acts as devil's advocate, identifying overbought risks, valuation bubbles, and macroeconomic headwinds.
3. **Investment Committee Synthesis (Lead Researcher)**:
   - Synthesizes dialectical arguments into an impartial institutional thesis.
4. **Personal Trading Coach**:
   - Assigns a holistic score (**1 to 10**), highlights behavioral traps (FOMO, disposition effect, overtrading), and recommends actionable management steps (Stop Loss trailing, profit-taking, sizing).

---

## 🔍 How to Use AI Analysis

The **AI Analysis** interface is organized into three primary tabs, prioritizing immediate access to existing reports:

### 1. 📜 Analysis Archive (Default View)
- Instantly review all previously generated multi-agent analysis and coaching reports.
- **Top KPI Metrics**: Total report count, average discipline score, and freshness indicator (fresh reports within 30 days vs stale analyses).
- **Filters & Search**: Fast search by symbol, status, and timeframe.
- **Retention & Purge**: Clean up outdated reports or test runs using the retention purge modal.

### 2. 📁 Portfolio Assets & Active Trades
- Select from existing inventory:
  - ⚡ **Open Stock Positions (Trades)**: The AI coaches your live position (entry price, unrealized PnL, active Stop Loss, and Take Profit). The latest coaching report for any trade is also directly accessible in its trade detail view under the **🤖 AI Coaching** tab.
  - 📊 **Portfolio Holdings**: Monitor long-term ETFs and Bonds.
  - 💡 **Active Trade Ideas**: Validate setups before execution.

### 3. 🔍 Arbitrary Stock Lookup (Free Ticker with Autocomplete)
- Search any global company or ticker (e.g., `NVDA`, `PLTR`, `Ferrari`, `ENI`).
- Integrated **real-time autocomplete** matches symbols and corporate names from the internal database.
- Select your primary exchange (`NASDAQ`, `NYSE`, `Euronext Milan`, `XETRA`, etc.) and start the analysis.

---

## ⚡ Transform into Action (Scouting Idea or Daily Note)

From the overview card of any analysis report, click **`⚡ Trasforma in Azione`**:
1. **Scouting Idea**: Save the stock to your Watchlist with pre-filled trigger prices, Stop Loss (technical support), Target Price (Wall Street consensus), and researcher thesis.
2. **Trading Note**: Add the reflection to your daily journal with emotion/mood sentiment and an integrated **WYSIWYG** rich text editor.

---

## ⚙️ LLM Provider & Credentials Setup

You do not need to edit system configuration files or restart Docker containers to enable AI coaching. Configure your preferred model directly from the UI:

1. Navigate to **Settings (`/settings`) -> AI Engine & Coaching (LLM)**.
2. Select your provider card:
   - **Google Gemini**: [Google AI Studio](https://aistudio.google.com/app/apikey).
   - **OpenAI**: [OpenAI Platform](https://platform.openai.com/api-keys).
   - **Anthropic Claude**: [Anthropic Console](https://console.anthropic.com/).
   - **OpenRouter**: unified gateway [OpenRouter.ai](https://openrouter.ai/keys) providing access to hundreds of AI models (DeepSeek, Llama, Claude, GPT, Gemini).
   - **OpenCode Zen**: unified OpenAI-compatible gateway [OpenCode Zen](https://opencode.ai/zen) (`https://opencode.ai/inference/openai/v1`) for curated frontier and open models with a single API key (paid models / Go subscription are supported from external clients).
   - **Ollama (Local / Self-Hosted)**: 100% private and runs locally on your machine (default endpoint `http://localhost:11434/v1` or `http://host.docker.internal:11434/v1` in Docker).
   - **Simulation (Mock)**: Offline demonstration mode requiring no API key or costs.
3. Enter your exact model identifier (from your provider's documentation) and your API Key (with visibility toggle 👁️).
4. Click **🔌 Test Connection** to verify credentials and measure network latency (ms) in real-time.
5. Click **💾 Save AI Configuration**: Credentials are encrypted and stored in your user preferences in the local database.

> **System Administrators**: To configure server-wide fallback credentials, refer to `.env.example` under `ANALYSIS_LLM_PROVIDER`, `ANALYSIS_LLM_MODEL`, `ANALYSIS_API_KEY`, and `ANALYSIS_BASE_URL`. Personal user settings always take precedence over `.env` defaults.


---

## Quantitative Regime & Volatility Intelligence (GARCH, ADF, HMM)

Alongside the Hurst Exponent and FFT spectral decomposition, the AI Analysis pipeline computes four quantitative metrics in a single unified pass (`compute_market_regime_intelligence`), displayed in the report header and the **Cyclical Analysis** tab:

```mermaid
flowchart LR
    OHLCV["2y OHLCV History"] --> SEAM["compute_market_regime_intelligence"]
    SEAM --> CYC["Hurst + FFT + Harmonic Wave"]
    SEAM --> HMM["2-State Gaussian HMM<br/>Regime + Probability"]
    SEAM --> GARCH["GARCH(1,1)<br/>1d / 5d Annualized Vol Forecast"]
    SEAM --> ADF["ADF Test & Half-Life<br/>Stationarity + Mean Reversion"]
    CYC --> AGENTS["Technical · Cyclical · Bear Agents"]
    HMM --> AGENTS
    GARCH --> AGENTS
    ADF --> AGENTS
```

1. **2-State Gaussian HMM Regime**: causally filters (no look-ahead) the current latent return state between **Bullish / Growth** and **Bearish / Defensive**, reporting current state probability and expected duration.
2. **GARCH(1,1) Volatility Forecast**: fits GARCH(1,1) via MLE to forecast **1-day** and **5-day** annualized volatility and compare them with long-run equilibrium volatility.
3. **ADF Stationarity & Half-Life**: runs an *Augmented Dickey-Fuller* test on log-prices and estimates the mean-reversion half-life in bars to validate cyclical vs trending behavior.
