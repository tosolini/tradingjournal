/**
 * TradingJournal Public Website — Single Source of Truth for Content
 * -----------------------------------------------------------------
 * When a new app feature ships:
 * 1. Update `meta.version` (matches frontend/package.json).
 * 2. Add/edit a card in `features` or a tab in `showcase`.
 * 3. Re-run `website/scripts/capture-screenshots.mjs` if UI changed.
 */

window.SITE_CONTENT = {
  meta: {
    name: "TradingJournal",
    version: "0.3.6",
    license: "MIT",
    repoUrl: "https://github.com/tosolini/tradingjournal",
    issuesUrl: "https://github.com/tosolini/tradingjournal/issues",
    docsUrl: "https://github.com/tosolini/tradingjournal/tree/main/frontend/src/docs/en",
    readmeUrl: "https://github.com/tosolini/tradingjournal#readme",
    ghcrBackend: "ghcr.io/tosolini/tradingjournal/backend:main",
    ghcrFrontend: "ghcr.io/tosolini/tradingjournal/frontend:main",
    author: {
      name: "Walter Tosolini",
      website: "https://www.tosolini.info",
      github: "https://github.com/tosolini",
      linkedin: "https://www.linkedin.com/in/waltertosolini/",
    },
  },

  proofItems: [
    { label: "100% Self-Hosted", detail: "Docker + PostgreSQL on your hardware" },
    { label: "Multi-Asset Native", detail: "Stocks, ETFs, Sovereign Bonds & Cash" },
    { label: "7 LLM Providers", detail: "Cloud keys or offline local Ollama" },
    { label: "Quant Engine", detail: "GARCH(1,1) · HMM · PSR · Ledoit-Wolf" },
  ],

  features: [
    {
      id: "cockpit",
      tag: "Execution",
      icon: "trending",
      title: "Trade Cockpit & 6-Step Wizard",
      summary:
        "Log trades via fast entry or a guided 6-step wizard with live Risk/Reward gauges, scale-in role badges, weighted-average PMC, and a TradingView-inspired Chart Annotation Studio.",
      highlights: ["Live R:R gauge", "Scale-in sequence", "Konva chart markup"],
      accent: "teal",
    },
    {
      id: "portfolio",
      tag: "Fixed Income",
      icon: "pie",
      title: "Portfolio, ETFs & Sovereign Bonds",
      summary:
        "Track multi-tranche holdings separately from swing trades with accrued interest, Newton-Raphson net/gross YTM solver, Euronext live bond sync, maturity countdowns, and coupon calendars.",
      highlights: ["Multi-tranche exits", "YTM & accrued interest", "Euronext sync"],
      accent: "blue",
    },
    {
      id: "quant",
      tag: "Quantitative",
      icon: "activity",
      title: "Quantitative Risk & Statistical Edge",
      summary:
        "Go beyond basic PnL with annualized Sharpe, Lo (2002) autocorrelation-adjusted t-stat, Probabilistic Sharpe Ratio, drawdown underwater duration, VaR/ES 95%, Half-Kelly ceiling, and Ledoit-Wolf risk.",
      highlights: ["PSR / DSR & Lo t-stat", "VaR / ES 95%", "Ledoit-Wolf covariance"],
      accent: "teal",
    },
    {
      id: "calendar",
      tag: "Timing",
      icon: "calendar",
      title: "Unified Calendar & Market Gantt",
      summary:
        "Review color-coded daily PnL badges alongside weekly W/L summaries, monthly KPI banners, a day-detail drawer, and a live global exchange Gantt covering core and 23/5 extended sessions.",
      highlights: ["Weekly PnL column", "Day-detail drawer", "Extended hours Gantt"],
      accent: "blue",
    },
    {
      id: "scouting",
      tag: "Discipline",
      icon: "book",
      title: "Scouting Ideas & Psychology Journal",
      summary:
        "Track watchlist setups with automated background price triggers and one-click trade conversion, paired with a WYSIWYG daily journal, mood tracking, and discipline checklists.",
      highlights: ["Automated price triggers", "1-click to trade", "Discipline tags"],
      accent: "teal",
    },
    {
      id: "ux",
      tag: "Workflow",
      icon: "command",
      title: "Command Palette, Alerts & Themes",
      summary:
        "Jump anywhere with Cmd+K, get persistent TP/SL, coupon, and bond maturity alerts across devices, switch seamlessly between Dark and Light modes, and browse full EN/IT localization.",
      highlights: ["⌘K fuzzy launcher", "Cross-device alerts", "Dark/Light · EN/IT"],
      accent: "blue",
    },
  ],

  showcase: [
    {
      id: "dashboard",
      label: "Dashboard",
      title: "Analytical Cockpit & Equity Curve",
      caption:
        "Hero KPIs, asset-filtered equity curve (Combined, Portfolio, Equities), Periodic Monthly/Weekly PnL bars, Expectancy, Best vs Worst Trade, and Quantitative Risk & Statistical Edge.",
      desktop: "assets/screenshots/desktop/dashboard.webp",
      desktopAlt: "TradingJournal Dashboard showing KPIs, equity curve, and quantitative edge metrics in English",
      mobile: "assets/screenshots/mobile/dashboard-mobile.webp",
      mobileAlt: "TradingJournal Dashboard on mobile viewport in English",
      route: "/",
    },
    {
      id: "ai-analysis",
      label: "AI Analysis",
      title: "Multi-Agent Debate & Personal Coach",
      caption:
        "Adversarial Bull vs Bear thesis synthesis enriched with Hurst/FFT cycles, 2-State Gaussian HMM regime, GARCH(1,1) volatility forecast, ADF stationarity, and 1–10 coaching score.",
      desktop: "assets/screenshots/desktop/ai-analysis.webp",
      desktopAlt: "TradingJournal AI Multi-Agent Analysis report showing score gauge and quantitative regime metrics",
      mobile: null,
      mobileAlt: null,
      route: "/analysis",
    },
    {
      id: "trades",
      label: "Trades",
      title: "Trade Ledger & Detail Cockpit",
      caption:
        "Filterable ledger with quick date presets, pagination, outcome chips, and a 3-pillar detail dossier highlighting average entry (PMC), live market delta, TP/SL gauge, and execution sequence.",
      desktop: "assets/screenshots/desktop/trades-list.webp",
      desktopAlt: "TradingJournal Trades list with pagination, date presets, and outcome filters",
      mobile: "assets/screenshots/mobile/trades-mobile.webp",
      mobileAlt: "TradingJournal Trades list on mobile viewport",
      route: "/trades",
    },
    {
      id: "trade-detail",
      label: "Trade Detail",
      title: "3-Pillar Trade Dossier & Scale-Ins",
      caption:
        "Inspect every execution tranche, net tax-aware TP/SL projections, live Yahoo Finance quotes, embedded AI Coaching tab, and attached annotated chart snapshots.",
      desktop: "assets/screenshots/desktop/trade-detail.webp",
      desktopAlt: "TradingJournal Trade Detail dossier with 3-pillar overview and execution strip",
      mobile: null,
      mobileAlt: null,
      route: "/trades/:id",
    },
    {
      id: "calendar",
      label: "Calendar",
      title: "Unified Monthly Journal Calendar",
      caption:
        "Color-coded daily PnL badges, consolidated Weekly Summary column with win/loss day ratios, monthly KPI banner, and instant day-detail drawer.",
      desktop: "assets/screenshots/desktop/calendar.webp",
      desktopAlt: "TradingJournal monthly calendar with daily PnL badges and weekly summary column",
      mobile: "assets/screenshots/mobile/calendar-mobile.webp",
      mobileAlt: "TradingJournal monthly calendar on mobile viewport",
      route: "/calendar",
    },
    {
      id: "markets",
      label: "Markets Gantt",
      title: "Global Exchange Hours Timeline",
      caption:
        "Track Core and 23/5 extended trading sessions across Europe, US, and Asia adjusted to your profile timezone.",
      desktop: "assets/screenshots/desktop/markets-gantt.webp",
      desktopAlt: "TradingJournal global markets Gantt chart showing core and extended hours",
      mobile: null,
      mobileAlt: null,
      route: "/calendar",
    },
    {
      id: "portfolio",
      label: "Portfolio",
      title: "ETFs, Allocation & Ledoit-Wolf Risk",
      caption:
        "Track multi-tranche ETFs and holdings separately from active trades with shrunk-covariance portfolio volatility, diversification ratio, and historical value evolution.",
      desktop: "assets/screenshots/desktop/portfolio-bonds.webp",
      desktopAlt: "TradingJournal Portfolio view with Ledoit-Wolf risk metrics and portfolio value evolution",
      mobile: null,
      mobileAlt: null,
      route: "/portfolio",
    },
    {
      id: "bonds",
      label: "Bonds & Income",
      title: "Fixed Income, Net YTM & Coupon Calendar",
      caption:
        "Dedicated sovereign bond engine with clean/dirty price, accrued interest, Newton-Raphson net YTM, CUM bonus eligibility, and exportable coupon cash flow calendar (.ics).",
      desktop: "assets/screenshots/desktop/bonds-income.webp",
      desktopAlt: "TradingJournal Bonds and Income tab showing YTM, accrued interest, and coupon cash flow calendar",
      mobile: null,
      mobileAlt: null,
      route: "/portfolio",
    },
    {
      id: "notes",
      label: "Notes & Scouting",
      title: "Discipline Journal & Automated Trade Ideas",
      caption:
        "Monitor watchlist price triggers with live proximity deltas and capture pre/post-market psychology inside a zero-dependency WYSIWYG editor.",
      desktop: "assets/screenshots/desktop/scouting.webp",
      desktopAlt: "TradingJournal Scouting & Trade Ideas watchlist with trigger prices",
      mobile: "assets/screenshots/mobile/notes-mobile.webp",
      mobileAlt: "TradingJournal Daily Notes on mobile viewport",
      route: "/notes",
    },
  ],

  providers: [
    { name: "Google Gemini", mode: "Cloud API" },
    { name: "OpenAI", mode: "Cloud API" },
    { name: "Anthropic Claude", mode: "Cloud API" },
    { name: "OpenRouter", mode: "Multi-model" },
    { name: "OpenCode Zen", mode: "Gateway" },
    { name: "Ollama", mode: "100% Local" },
    { name: "Mock Simulation", mode: "Offline Demo" },
  ],
};
