import { useQuery } from "@tanstack/react-query";
import { AreaSeries, ColorType, LineSeries, createChart, type IChartApi, type ISeriesApi } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useTheme } from "../contexts/ThemeContext";
import { AllAssetsPnlPoint, DashboardAllocation, DashboardKpis, MonthlyPnlPoint, PortfolioHistoryPoint, StrategyHealthMetrics, TradeStat, WeeklyPnlPoint, api, dashboardKpis } from "../lib/api";
import { useChartLabels } from "../lib/useChartLabels";
import { DashboardSkeleton } from "../components/DashboardSkeleton";

function asNumber(value: string | number | undefined): number {
  if (value === undefined) return 0;
  if (typeof value === "number") return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatMoney(value: string | number | undefined, currency?: string, locale = "it-IT"): string {
  const n = asNumber(value);
  const normalized = (currency || "").trim().toUpperCase();
  if (!normalized) return n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (normalized === "MIX") {
    return `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${normalized}`;
  }
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: normalized }).format(n);
  } catch {
    return `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${normalized}`;
  }
}

function formatSignedMoney(value: string | number | undefined, currency?: string, locale = "it-IT"): string {
  const n = asNumber(value);
  const sign = n < 0 ? "-" : n > 0 ? "+" : "";
  return `${sign}${formatMoney(Math.abs(n), currency, locale)}`;
}

function formatPct(value: string | number | undefined, locale = "it-IT"): string {
  const n = asNumber(value);
  const formatted = Math.abs(n).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n >= 0 ? "+" : "-"}${formatted}%`;
}

function pnlTone(n: number): string {
  if (n > 0) return "text-teal-300 dark:text-teal-700";
  if (n < 0) return "text-red-400 dark:text-red-600";
  return "text-slate-300 dark:text-slate-500";
}

function monthLabel(month: string, locale: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(year, m - 1, 1));
}

/* ─── Hero KPI card ──────────────── */
function KpiCard({
  label,
  value,
  tone = "text-slate-100 dark:text-slate-800",
  caption,
  delay = 0,
}: {
  label: string;
  value: string;
  tone?: string;
  caption?: string;
  delay?: number;
}) {
  return (
    <article className="card relative overflow-hidden p-4 fade-up" style={{ animationDelay: `${delay}ms` }}>
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-teal-400/60 to-transparent" />
      <div className="text-xs font-medium uppercase tracking-widest text-slate-400 dark:text-slate-500">{label}</div>
      <div className={`mt-2 text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
      {caption && <div className="mt-1 text-xs text-slate-400 dark:text-slate-500">{caption}</div>}
    </article>
  );
}

function Panel({
  title,
  aside,
  children,
  className = "",
  delay = 0,
}: {
  title?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <section className={`card overflow-hidden fade-up ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {(title || aside) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/40 px-4 py-3 dark:border-slate-300/30">
          <h2 className="text-sm font-semibold text-slate-200 dark:text-slate-800">{title}</h2>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

/* ─── Equity curve (lightweight-charts) ── */
type RangeKey = "1M" | "3M" | "6M" | "1Y" | "ALL";
export type ChartAssetFilter = "all" | "portfolio" | "trades";

function EquityChartPanel({
  data,
  currency,
  defaultFilter = "all",
}: {
  data: DashboardKpis["portfolio_history"];
  currency?: string;
  defaultFilter?: ChartAssetFilter;
}) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const ref = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRefs = useRef<{ valueLine?: ISeriesApi<"Line">; cost?: ISeriesApi<"Line"> }>({});
  const [showLabels, toggleLabels] = useChartLabels();
  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;
  const [range, setRange] = useState<RangeKey>("ALL");
  const [filter, setFilter] = useState<ChartAssetFilter>(defaultFilter);
  const [hasUserChangedFilter, setHasUserChangedFilter] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<PortfolioHistoryPoint | null>(null);

  useEffect(() => {
    if (!hasUserChangedFilter) {
      setFilter(defaultFilter);
    }
  }, [defaultFilter, hasUserChangedFilter]);
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";

  const cutoff = (months: number): string => {
    const lastDateStr = activePoints.length ? activePoints[activePoints.length - 1].date : null;
    const d = lastDateStr ? new Date(lastDateStr + "T00:00:00") : new Date();
    const originalDay = d.getDate();
    d.setMonth(d.getMonth() - months);
    if (d.getDate() !== originalDay) {
      d.setDate(0);
    }
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  };
  const mappedPoints = useMemo(() => {
    return data.map((p) => {
      let val = p.value;
      let cst = p.cost;
      if (filter === "portfolio") {
        val = p.holdings_value ?? 0;
        cst = p.holdings_cost ?? 0;
      } else if (filter === "trades") {
        val = p.trades_value ?? 0;
        cst = p.trades_cost ?? 0;
      }
      return {
        ...p,
        value: val,
        cost: cst,
      };
    });
  }, [data, filter]);

  // Trim leading zeros before any activity in the selected category
  const activePoints = useMemo(() => {
    if (filter === "all") return mappedPoints;
    const firstActiveIdx = mappedPoints.findIndex((p) => p.value > 0 || (p.cost != null && p.cost > 0));
    return firstActiveIdx === -1 ? [] : mappedPoints.slice(firstActiveIdx);
  }, [mappedPoints, filter]);

  const visible = useMemo(() => {
    if (!activePoints.length) return activePoints;
    const from = range === "ALL" ? null : cutoff({ "1M": 1, "3M": 3, "6M": 6, "1Y": 12 }[range]);
    return from ? activePoints.filter((p) => p.date >= from) : activePoints;
  }, [activePoints, range]);
  useEffect(() => {
    if (!ref.current || visible.length < 2) return;
    const isDark = theme === "dark";
    const chart = createChart(ref.current, {
      autoSize: true,
      height: 320,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: isDark ? "#94a3b8" : "#64748b",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: isDark ? "rgba(148,163,184,0.08)" : "rgba(100,116,139,0.14)" },
        horzLines: { color: isDark ? "rgba(148,163,184,0.08)" : "rgba(100,116,139,0.14)" },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false,
        timeVisible: false,
        fixLeftEdge: true,
        rightOffsetPixels: showLabelsRef.current ? 90 : 10,
      },
      crosshair: {
        vertLine: {
          color: isDark ? "rgba(45,212,191,0.4)" : "rgba(13,148,136,0.4)",
          labelBackgroundColor: isDark ? "#14b8a6" : "#0f766e",
        },
        horzLine: {
          color: isDark ? "rgba(45,212,191,0.4)" : "rgba(13,148,136,0.4)",
          labelBackgroundColor: isDark ? "#14b8a6" : "#0f766e",
        },
      },
    });

    const hasCost = visible.some((p) => p.cost != null && p.cost > 0);

    // Subtle area fill behind the value line
    const area = chart.addSeries(AreaSeries, {
      lineColor: "transparent",
      lineVisible: false,
      topColor: isDark ? "rgba(45, 212, 191, 0.18)" : "rgba(13, 148, 136, 0.16)",
      bottomColor: isDark ? "rgba(45, 212, 191, 0.01)" : "rgba(13, 148, 136, 0.02)",
      lineWidth: 1,
      priceLineVisible: false,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    area.setData(visible.map((p) => ({ time: p.date, value: p.value })));

    // Dynamic market value line: colored green/teal above cost, red below cost per date
    const valueLine = chart.addSeries(LineSeries, {
      lineWidth: 3,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      title: showLabelsRef.current ? t("dashboard.market_value") : "",
    });

    const linePoints = visible.map((p) => {
      const isProfit = p.cost == null || p.cost <= 0 ? true : p.value >= p.cost;
      const pointColor = isProfit
        ? isDark
          ? "#2dd4bf"
          : "#0d9488" // Teal / Emerald when above cost
        : isDark
        ? "#f87171"
        : "#dc2626"; // Red when below cost

      return {
        time: p.date,
        value: p.value,
        color: pointColor,
      };
    });
    valueLine.setData(linePoints);

    let cost: ISeriesApi<"Line"> | undefined;
    if (hasCost) {
      cost = chart.addSeries(LineSeries, {
        color: isDark ? "#fbbf24" : "#d97706",
        lineWidth: 2,
        lineStyle: 2 as const,
        priceLineVisible: false,
        priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        title: showLabelsRef.current ? t("dashboard.nominal_cost_short") : "",
      });
      cost.setData(visible.map((p) => ({ time: p.date, value: p.cost })));
    }

    chartRef.current = chart;
    seriesRefs.current = { valueLine, cost };

    chart.timeScale().fitContent();

    const resizeObserver = new ResizeObserver(() => {
      chart.timeScale().fitContent();
    });
    resizeObserver.observe(ref.current);

    chart.subscribeCrosshairMove((param) => {
      if (!param || !param.time || !param.point) {
        setHoveredPoint(null);
        return;
      }
      const timeStr = typeof param.time === "string" ? param.time : "";
      if (!timeStr) {
        setHoveredPoint(null);
        return;
      }
      const match = visible.find((p) => p.date === timeStr);
      setHoveredPoint(match ?? null);
    });

    return () => {
      resizeObserver.disconnect();
      chartRef.current = null;
      seriesRefs.current = {};
      chart.remove();
    };
  }, [visible, theme, t]);

  useEffect(() => {
    const { valueLine, cost } = seriesRefs.current;
    valueLine?.applyOptions({ title: showLabels ? t("dashboard.market_value") : "" });
    cost?.applyOptions({ title: showLabels ? t("dashboard.nominal_cost_short") : "" });
    chartRef.current?.timeScale().applyOptions({
      rightOffsetPixels: showLabels ? 90 : 10,
    });
  }, [showLabels, t]);

  const latest = visible[visible.length - 1];
  const active = hoveredPoint ?? latest;
  const isHovered = hoveredPoint !== null;

  const activeValue = active ? active.value : 0;
  const activeCost = active ? active.cost : 0;
  const activeDelta = activeValue - activeCost;
  const activeDeltaPct = activeCost > 0 ? (activeDelta / activeCost) * 100 : 0;

  const ranges: { key: RangeKey; label: string }[] = [
    { key: "1M", label: t("dashboard.range_1m") },
    { key: "3M", label: t("dashboard.range_3m") },
    { key: "6M", label: t("dashboard.range_6m") },
    { key: "1Y", label: t("dashboard.range_1y") },
    { key: "ALL", label: t("dashboard.range_all") },
  ];

  const assetFilters: { key: ChartAssetFilter; label: string; description: string }[] = [
    {
      key: "all",
      label: t("dashboard.filter_all"),
      description: t("dashboard.filter_all_title"),
    },
    {
      key: "portfolio",
      label: t("dashboard.filter_portfolio"),
      description: t("dashboard.filter_portfolio_title"),
    },
    {
      key: "trades",
      label: t("dashboard.filter_trades"),
      description: t("dashboard.filter_trades_title"),
    },
  ];

  return (
    <Panel
      title={t("dashboard.equity")}
      className="xl:col-span-2"
      aside={
        <div className="flex flex-wrap items-center gap-2">
          {/* Asset filter selector */}
          <div
            className="flex rounded-lg border border-slate-600/50 p-0.5 text-xs dark:border-slate-300/60"
            role="group"
            aria-label={t("dashboard.filter_aria")}
          >
            {assetFilters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setFilter(f.key);
                  setHasUserChangedFilter(true);
                  setHoveredPoint(null);
                }}
                title={f.description}
                className={`rounded-md px-2.5 py-1 transition ${
                  filter === f.key
                    ? "bg-teal-500 font-semibold text-slate-950"
                    : "text-slate-400 hover:text-slate-200 dark:text-slate-500 dark:hover:text-slate-800"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Time range selector */}
          <div
            className="flex rounded-lg border border-slate-600/50 p-0.5 text-xs dark:border-slate-300/60"
            role="group"
            aria-label={t("dashboard.range_aria")}
          >
            {ranges.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => {
                  setRange(r.key);
                  setHoveredPoint(null);
                }}
                className={`rounded-md px-2 py-1 transition ${
                  range === r.key
                    ? "bg-teal-500 font-semibold text-slate-950"
                    : "text-slate-400 hover:text-slate-200 dark:text-slate-500 dark:hover:text-slate-800"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleLabels}
            aria-pressed={showLabels}
            title={t("charts.toggle_labels_tooltip")}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              showLabels
                ? "border-teal-500/40 bg-teal-500/15 text-teal-300 dark:border-teal-600/40 dark:text-teal-800"
                : "border-slate-600/50 text-slate-400 hover:text-slate-200 dark:border-slate-300/60 dark:text-slate-500 dark:hover:text-slate-800"
            }`}
          >
            {t("charts.labels")}
          </button>
        </div>
      }
    >
      {/* Legend & Theoretical Performance Bar */}
      {latest && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/40 pb-3 dark:border-slate-200/60 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {/* Valore di Mercato Badge */}
            <div className="flex items-center gap-1.5 rounded-md border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-teal-300 dark:border-teal-300 dark:bg-teal-50 dark:text-teal-700">
              <span className="h-2 w-2 rounded-full bg-teal-400 dark:bg-teal-600 ring-2 ring-teal-400/20" />
              <span className="font-medium text-slate-300 dark:text-slate-600">{t("dashboard.market_value")}:</span>
              <span className="font-bold tabular-nums text-slate-100 dark:text-slate-900">
                {formatMoney(activeValue, currency, locale)}
              </span>
            </div>

            {/* Valore Nominale / Capitale Acquistato Badge */}
            <div className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-300 dark:border-amber-300 dark:bg-amber-50 dark:text-amber-700">
              <span className="h-0.5 w-3.5 border-t-2 border-dashed border-amber-400 dark:border-amber-600" />
              <span className="font-medium text-slate-300 dark:text-slate-600">{t("dashboard.nominal_cost_short")}:</span>
              <span className="font-bold tabular-nums text-slate-100 dark:text-slate-900">
                {formatMoney(activeCost, currency, locale)}
              </span>
            </div>

            {/* Theoretical Return vs Invested Capital */}
            <div
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 tabular-nums ${
                activeDelta >= 0
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 dark:border-emerald-200 dark:bg-emerald-50 dark:text-emerald-700"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-300 dark:border-rose-200 dark:bg-rose-50 dark:text-rose-700"
              }`}
            >
              <span className="font-medium text-slate-300 dark:text-slate-600">{t("dashboard.theoretical_gain")}:</span>
              <span className="font-bold">
                {formatSignedMoney(activeDelta, currency, locale)} ({formatPct(activeDeltaPct, locale)})
              </span>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
            {isHovered && active ? (
              <span className="font-semibold text-teal-400 dark:text-teal-600">📅 {active.date}</span>
            ) : (
              <span>{t("dashboard.updated")} <strong className="text-slate-300 dark:text-slate-700">{latest.date}</strong></span>
            )}
          </div>
        </div>
      )}

      {visible.length < 2 ? (
        <div className="flex h-64 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {filter === "all" ? t("dashboard.no_history") : t("dashboard.no_history_filter")}
        </div>
      ) : (
        <div ref={ref} className="w-full px-1 pt-1" />
      )}
    </Panel>
  );
}

/* ─── Win / loss donut ───────────── */
function OutcomeDonut({ kpis }: { kpis: DashboardKpis }) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  const { wins, losses, breakeven } = kpis;
  const total = wins + losses + breakeven;
  const winRate = total > 0 ? (wins / (wins + losses || 1)) * 100 : 0;

  const r = 52;
  const c = 2 * Math.PI * r;
  const segments = [
    { value: wins, color: isDark ? "#2dd4bf" : "#0d9488", label: t("dashboard.wins") },
    { value: losses, color: isDark ? "#f87171" : "#dc2626", label: t("dashboard.losses") },
    { value: breakeven, color: "#64748b", label: t("dashboard.breakeven") },
  ];
  const sum = segments.reduce((s, seg) => s + seg.value, 0) || 1;

  let offset = 0;
  const arcs = segments
    .filter((seg) => seg.value > 0)
    .map((seg) => {
      const len = (seg.value / sum) * c;
      const arc = { ...seg, len, offset };
      offset += len;
      return arc;
    });

  const stats: { label: string; kind: "factor" | "win" | "loss"; value: number }[] = [
    { label: t("dashboard.profit_factor"), kind: "factor", value: asNumber(kpis.profit_factor) },
    { label: t("dashboard.avg_win"), kind: "win", value: asNumber(kpis.avg_win) },
    { label: t("dashboard.avg_loss"), kind: "loss", value: asNumber(kpis.avg_loss) },
  ];

  const statTone = (s: (typeof stats)[number]): string => {
    if (s.kind === "factor") return s.value >= 1 ? (isDark ? "#2dd4bf" : "#0d9488") : (isDark ? "#f87171" : "#dc2626");
    if (s.kind === "win") return isDark ? "#2dd4bf" : "#0d9488";
    return isDark ? "#f87171" : "#dc2626";
  };

  const statText = (s: (typeof stats)[number]): string => {
    if (s.kind === "factor") {
      return s.value > 0 && asNumber(kpis.gross_losses) === 0 ? "∞" : s.value.toFixed(2);
    }
    return formatSignedMoney(s.kind === "loss" ? -s.value : s.value, undefined, locale);
  };

  return (
    <Panel title={t("dashboard.outcomes")}>
      {total === 0 || wins + losses === 0 ? (
        <div className="flex h-64 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {t("dashboard.no_outcomes")}
        </div>
      ) : (
        <div className="flex h-full flex-col gap-4 p-4">
          <div className="relative mx-auto">
            <svg width="160" height="160" viewBox="0 0 120 120" role="img" aria-label={t("dashboard.outcomes")}>
              <circle cx="60" cy="60" r={r} fill="none" stroke={isDark ? "#94a3b8" : "#64748b"} strokeWidth="11" opacity="0.15" />
              {arcs.map((arc) => (
                <circle
                  key={arc.label}
                  cx="60"
                  cy="60"
                  r={r}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth="11"
                  strokeDasharray={`${arc.len} ${c - arc.len}`}
                  strokeDashoffset={-arc.offset}
                  transform="rotate(-90 60 60)"
                >
                  <title>{`${arc.label}: ${arc.value}`}</title>
                </circle>
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-3xl font-bold tabular-nums text-slate-100 dark:text-slate-800">
                {Number.isFinite(winRate) ? `${Math.round(winRate)}%` : "—"}
              </div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400 dark:text-slate-500">
                {t("dashboard.win_rate")}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-4 text-xs">
            {segments.map((seg) => (
              <span key={seg.label} className="flex items-center gap-1.5 text-slate-300 dark:text-slate-700">
                <span className="h-2 w-2 rounded-full" style={{ background: seg.color }} />
                {seg.label} · <span className="tabular-nums">{seg.value}</span>
              </span>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-slate-700/40 pt-3 dark:border-slate-300/30">
            {stats.map((s) => (
              <div key={s.label} className="text-center">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500">{s.label}</div>
                <div className="mt-0.5 text-sm font-semibold tabular-nums" style={{ color: statTone(s) }}>
                  {statText(s)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ─── All-assets daily PnL (trades + holdings) ───────────── */
function AllAssetsDailyPnlPanel({ data }: { data: AllAssetsPnlPoint[] }) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const recent = data.slice(-30);
  const cumulative = data.length > 0 ? asNumber(data[data.length - 1].cumulative_pnl) : 0;
  const maxAbs = Math.max(1, ...recent.map((p) => Math.abs(asNumber(p.day_pnl))));
  const W = 280;
  const H = 130;
  const pad = 10;
  const zero = H / 2;
  const scale = (H / 2 - pad) / maxAbs;
  const barW = Math.min(10, (W - pad * 2) / Math.max(recent.length, 1) - 2);

  const hoveredItem = hoveredIndex !== null ? recent[hoveredIndex] : null;

  return (
    <Panel
      title={t("dashboard.all_assets_pnl")}
      aside={
        hoveredItem ? (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
              {hoveredItem.date}:
            </span>
            <span className={`text-sm font-bold tabular-nums ${pnlTone(asNumber(hoveredItem.day_pnl))}`}>
              {formatSignedMoney(hoveredItem.day_pnl, undefined, locale)}
            </span>
          </div>
        ) : (
          <span className={`text-sm font-semibold tabular-nums ${pnlTone(cumulative)}`}>
            {formatSignedMoney(cumulative, undefined, locale)}
          </span>
        )
      }
    >
      {recent.length === 0 ? (
        <div className="flex h-40 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {t("dashboard.no_daily_pnl")}
        </div>
      ) : (
        <div className="px-2 py-3" onMouseLeave={() => setHoveredIndex(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
            <line x1={pad} y1={zero} x2={W - pad} y2={zero} stroke="#64748b" strokeOpacity="0.35" strokeWidth="1" />
            {recent.map((p, i) => {
              const value = asNumber(p.day_pnl);
              const h = Math.abs(value) * scale;
              const x = pad + i * ((W - pad * 2) / recent.length) + (W - pad * 2) / recent.length / 2 - barW / 2;
              const y = value >= 0 ? zero - h : zero;
              const isHovered = hoveredIndex === i;
              return (
                <g key={p.date} className="cursor-pointer">
                  {isHovered && (
                    <rect
                      x={x - 1.5}
                      y={Math.min(y, zero) - 2}
                      width={barW + 3}
                      height={Math.max(h, 1.5) + 4}
                      rx="2.5"
                      fill="none"
                      stroke={value >= 0 ? "#2dd4bf" : "#f87171"}
                      strokeWidth="1.5"
                    />
                  )}
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(h, 1.5)}
                    rx="1.5"
                    fill={value >= 0 ? (isDark ? "#2dd4bf" : "#0d9488") : (isDark ? "#f87171" : "#dc2626")}
                    opacity={hoveredIndex === null || isHovered ? 1 : 0.45}
                    onMouseEnter={() => setHoveredIndex(i)}
                    className="transition-all duration-150"
                  >
                    <title>{`${p.date}: ${formatSignedMoney(asNumber(p.day_pnl), undefined, locale)}`}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </Panel>
  );
}

/* ─── Monthly & Weekly PnL bars ───────────── */
function PeriodicPnlBars({
  monthly,
  weekly,
  daily,
}: {
  monthly: MonthlyPnlPoint[];
  weekly?: WeeklyPnlPoint[];
  daily?: AllAssetsPnlPoint[];
}) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  const [period, setPeriod] = useState<"month" | "week">("month");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  // Compute monthly series if not supplied by backend
  const computedMonthly = useMemo<MonthlyPnlPoint[]>(() => {
    if (monthly && monthly.length > 0) return monthly;
    if (!daily || daily.length === 0) return [];

    const monthMap = new Map<string, { realized: number; count: number }>();
    for (const p of daily) {
      const monthKey = p.date.slice(0, 7);
      const curr = monthMap.get(monthKey) || { realized: 0, count: 0 };
      curr.realized += asNumber(p.day_pnl);
      curr.count += 1;
      monthMap.set(monthKey, curr);
    }

    return Array.from(monthMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, val]) => ({
        month,
        realized: String(val.realized),
        count: val.count,
      }));
  }, [monthly, daily]);

  // Compute weekly series if not supplied by backend
  const computedWeekly = useMemo<WeeklyPnlPoint[]>(() => {
    if (weekly && weekly.length > 0) return weekly;
    if (!daily || daily.length === 0) return [];

    const weekMap = new Map<string, { realized: number; count: number }>();
    for (const p of daily) {
      const d = new Date(p.date);
      const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
      const dayNr = target.getUTCDay() || 7;
      target.setUTCDate(target.getUTCDate() + 4 - dayNr);
      const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
      const weekNr = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
      const key = `${target.getUTCFullYear()}-W${String(weekNr).padStart(2, "0")}`;

      const curr = weekMap.get(key) || { realized: 0, count: 0 };
      curr.realized += asNumber(p.day_pnl);
      curr.count += 1;
      weekMap.set(key, curr);
    }

    return Array.from(weekMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([week, val]) => ({
        week,
        realized: String(val.realized),
        count: val.count,
      }));
  }, [weekly, daily]);

  const isRealized = period === "month" ? (monthly && monthly.length > 0) : (weekly && weekly.length > 0);
  const items = period === "month" ? computedMonthly.slice(-12) : computedWeekly.slice(-12);
  const maxAbs = Math.max(1, ...items.map((m) => Math.abs(asNumber(m.realized))));
  const total = items.reduce((s, m) => s + asNumber(m.realized), 0);
  const W = 280;
  const H = 150;
  const pad = 12;
  const zero = pad + (H - pad * 2) * (maxAbs / (maxAbs * 2));
  const scale = (H - pad * 2) / 2 / maxAbs;
  const barW = Math.min(period === "month" ? 26 : 18, (W - pad * 2) / Math.max(items.length, 1) - 6);

  const hoveredItem = hoveredIndex !== null ? items[hoveredIndex] : null;

  const itemLabel = (key: string) => {
    if (period === "month") {
      return monthLabel(key, locale);
    }
    const weekNum = key.split("-W")[1] || key;
    return `S${weekNum}`;
  };

  const itemFullTitle = (item: MonthlyPnlPoint | WeeklyPnlPoint) => {
    const labelType = isRealized ? "" : ` (${t("dashboard.all_assets_short")})`;
    if ("month" in item) {
      return `${monthLabel(item.month, locale)}${labelType}: ${formatSignedMoney(item.realized)} (${item.count})`;
    }
    return `${t("calendar.week_summary", { week: item.week.split("-W")[1] || item.week })}${labelType}: ${formatSignedMoney(item.realized)} (${item.count})`;
  };

  return (
    <Panel
      title={
        <span className="flex items-center gap-1.5">
          <span>{period === "month" ? t("dashboard.monthly_pnl") : t("dashboard.weekly_pnl")}</span>
          {!isRealized && items.length > 0 && (
            <span className="rounded bg-teal-500/10 px-1.5 py-0.5 text-[10px] font-normal text-teal-400 dark:text-teal-700">
              {t("dashboard.all_assets_short")}
            </span>
          )}
        </span>
      }
      aside={
        <div className="flex items-center gap-2.5">
          {hoveredItem ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {itemLabel("month" in hoveredItem ? hoveredItem.month : hoveredItem.week)}:
              </span>
              <span className={`text-xs font-bold tabular-nums ${pnlTone(asNumber(hoveredItem.realized))}`}>
                {formatSignedMoney(hoveredItem.realized, undefined, locale)}
              </span>
            </div>
          ) : (
            <span className={`text-xs font-semibold tabular-nums ${pnlTone(total)}`}>
              {formatSignedMoney(total, undefined, locale)}
            </span>
          )}

          {/* Period Switcher */}
          <div className="flex rounded-md border border-slate-700/60 p-0.5 text-[10px] dark:border-slate-300/60">
            <button
              type="button"
              onClick={() => {
                setPeriod("month");
                setHoveredIndex(null);
              }}
              className={`rounded px-1.5 py-0.5 transition cursor-pointer font-medium ${
                period === "month"
                  ? "bg-teal-500 font-bold text-slate-950"
                  : "text-slate-400 hover:text-slate-200 dark:text-slate-500 dark:hover:text-slate-800"
              }`}
            >
              {t("dashboard.period_monthly")}
            </button>
            <button
              type="button"
              onClick={() => {
                setPeriod("week");
                setHoveredIndex(null);
              }}
              className={`rounded px-1.5 py-0.5 transition cursor-pointer font-medium ${
                period === "week"
                  ? "bg-teal-500 font-bold text-slate-950"
                  : "text-slate-400 hover:text-slate-200 dark:text-slate-500 dark:hover:text-slate-800"
              }`}
            >
              {t("dashboard.period_weekly")}
            </button>
          </div>
        </div>
      }
    >
      {items.length === 0 ? (
        <div className="flex h-52 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {period === "month" ? t("dashboard.no_monthly") : t("dashboard.no_weekly")}
        </div>
      ) : (
        <div className="px-2 py-3" onMouseLeave={() => setHoveredIndex(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="PnL Chart">
            <line x1={pad} y1={zero} x2={W - pad} y2={zero} stroke="#64748b" strokeOpacity="0.35" strokeWidth="1" />
            {items.map((item, i) => {
              const value = asNumber(item.realized);
              const h = Math.abs(value) * scale;
              const x = pad + i * ((W - pad * 2) / items.length) + (W - pad * 2) / items.length / 2 - barW / 2;
              const y = value >= 0 ? zero - h : zero;
              const isHovered = hoveredIndex === i;
              const key = "month" in item ? item.month : item.week;
              return (
                <g key={key} className="cursor-pointer">
                  {isHovered && (
                    <rect
                      x={x - 2}
                      y={Math.min(y, zero) - 2}
                      width={barW + 4}
                      height={Math.max(h, 1.5) + 4}
                      rx="3"
                      fill="none"
                      stroke={value >= 0 ? "#2dd4bf" : "#f87171"}
                      strokeWidth="1.5"
                    />
                  )}
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(h, 1.5)}
                    rx="2"
                    fill={value >= 0 ? (isDark ? "#2dd4bf" : "#0d9488") : (isDark ? "#f87171" : "#dc2626")}
                    opacity={hoveredIndex === null || isHovered ? 1 : 0.45}
                    onMouseEnter={() => setHoveredIndex(i)}
                    className="transition-all duration-150"
                  >
                    <title>{itemFullTitle(item)}</title>
                  </rect>
                  <text
                    x={x + barW / 2}
                    y={H - 3}
                    textAnchor="middle"
                    fontSize={period === "month" ? "9" : "8"}
                    fontWeight={isHovered ? "bold" : "normal"}
                    fill={isHovered ? (isDark ? "#ffffff" : "#0f172a") : (isDark ? "#94a3b8" : "#64748b")}
                  >
                    {itemLabel(key)}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className="px-3 pb-1 text-right text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {items.length} {period === "month" ? t("dashboard.months") : t("dashboard.weeks")}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ─── Asset allocation ───────────── */
function AllocationPanel({ allocation, classes }: { allocation: DashboardAllocation[]; classes: DashboardAllocation[] }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";

  const formatInstrumentType = (type: string): string => {
    const norm = (type || "").toLowerCase();
    switch (norm) {
      case "stock":
      case "shares":
      case "equity":
        return t("dashboard.class_stock");
      case "bond":
      case "government_bond":
      case "titolo_di_stato":
        return t("dashboard.class_bond");
      case "etf":
        return t("dashboard.class_etf");
      case "fund":
        return t("dashboard.class_fund");
      case "crypto":
        return t("dashboard.class_crypto");
      default:
        return norm.toUpperCase();
    }
  };
  return (
    <Panel title={t("dashboard.allocation")} className="xl:col-span-2">
      {allocation.length === 0 ? (
        <div className="flex h-52 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {t("dashboard.no_allocation")}
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {allocation.map((a, i) => {
            const detailUrl = a.holding_id
              ? `/portfolio/holdings/${a.holding_id}`
              : a.trade_id
              ? `/trades/${a.trade_id}`
              : null;
            return (
              <div key={a.symbol} className="fade-up" style={{ animationDelay: `${i * 40}ms` }}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <div className="flex min-w-0 items-baseline gap-2">
                    {detailUrl ? (
                      <Link
                        to={detailUrl}
                        className="font-semibold text-teal-300 hover:text-teal-200 dark:text-teal-800 dark:hover:text-teal-700 hover:underline transition-colors"
                        title={t("portfolio.view_detail")}
                      >
                        {a.symbol}
                      </Link>
                    ) : (
                      <span className="font-semibold text-teal-300 dark:text-teal-800">{a.symbol}</span>
                    )}
                    <span className="truncate text-xs text-slate-400 dark:text-slate-500">{a.name}</span>
                    <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] uppercase text-slate-400 dark:bg-slate-200 dark:text-slate-700">
                      {formatInstrumentType(a.instrument_type)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-baseline gap-3 tabular-nums">
                    <span className="text-slate-200 dark:text-slate-700">{formatMoney(a.market_value, undefined, locale)}</span>
                    <span className="w-12 text-right text-xs text-slate-400 dark:text-slate-500">{a.weight_pct.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-700/40 dark:bg-slate-300/40">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-600 to-sky-600 dark:from-teal-400 dark:to-sky-400"
                    style={{ width: `${Math.min(a.weight_pct, 100)}%` }}
                  />
                </div>
              </div>
            );
          })}
          {classes.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-700/40 pt-3 dark:border-slate-300/30">
              <span className="text-[10px] uppercase tracking-widest text-slate-400 dark:text-slate-500">
                {t("dashboard.by_class")}
              </span>
              {classes.map((c) => (
                <span
                  key={c.instrument_type}
                  className="rounded-full border border-slate-600/60 px-2.5 py-0.5 text-xs text-slate-300 dark:border-slate-300/60 dark:text-slate-700"
                >
                  {formatInstrumentType(c.instrument_type)} · {c.weight_pct.toFixed(0)}%
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

/* ─── Capital composition donut ───────────── */
const PIE_COLORS = [
  "#2dd4bf",
  "#38bdf8",
  "#f59e0b",
  "#a78bfa",
  "#fb7185",
  "#34d399",
  "#f97316",
  "#60a5fa",
  "#c084fc",
  "#facc15",
];

type PieSlice = {
  key: string;
  label: string;
  value: number;
  weight: number;
  color: string;
};

function AllocationPiePanel({
  allocation,
  classes,
  currency,
}: {
  allocation: DashboardAllocation[];
  classes: DashboardAllocation[];
  currency?: string;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  const [mode, setMode] = useState<"class" | "asset">("class");

  const formatInstrumentType = (type: string): string => {
    const norm = (type || "").toLowerCase();
    switch (norm) {
      case "stock":
      case "shares":
      case "equity":
        return t("dashboard.class_stock");
      case "bond":
      case "government_bond":
      case "titolo_di_stato":
        return t("dashboard.class_bond");
      case "etf":
        return t("dashboard.class_etf");
      case "fund":
        return t("dashboard.class_fund");
      case "crypto":
        return t("dashboard.class_crypto");
      default:
        return norm.toUpperCase();
    }
  };

  const slices = useMemo<PieSlice[]>(() => {
    if (mode === "class") {
      return classes.map((item, index) => ({
        key: item.instrument_type,
        label: formatInstrumentType(item.instrument_type),
        value: asNumber(item.market_value),
        weight: item.weight_pct,
        color: PIE_COLORS[index % PIE_COLORS.length],
      }));
    }

    const assetSlices: PieSlice[] = allocation.map((item, index) => ({
      key: item.symbol,
      label: item.symbol,
      value: asNumber(item.market_value),
      weight: item.weight_pct,
      color: PIE_COLORS[index % PIE_COLORS.length],
    }));
    const totalValue = classes.reduce(
      (sum, item) => sum + asNumber(item.market_value),
      0,
    );
    const listedValue = assetSlices.reduce((sum, item) => sum + item.value, 0);
    const remaining = Math.max(0, totalValue - listedValue);
    if (remaining > 0.01) {
      assetSlices.push({
        key: "__other__",
        label: t("dashboard.other_assets"),
        value: remaining,
        weight: totalValue > 0 ? (remaining / totalValue) * 100 : 0,
        color: "#64748b",
      });
    }
    return assetSlices;
  }, [mode, allocation, classes, t]);

  const total = slices.reduce((sum, item) => sum + item.value, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <Panel title={t("dashboard.capital_composition")}>
      <div className="p-4">
        <div className="mb-3 flex justify-end gap-1 text-[10px]">
          <button
            type="button"
            onClick={() => setMode("class")}
            className={`rounded px-2 py-1 font-medium transition ${
              mode === "class"
                ? "bg-teal-500 font-bold text-slate-950"
                : "text-slate-400 hover:text-slate-200 dark:text-slate-500"
            }`}
          >
            {t("dashboard.pie_by_class")}
          </button>
          <button
            type="button"
            onClick={() => setMode("asset")}
            className={`rounded px-2 py-1 font-medium transition ${
              mode === "asset"
                ? "bg-teal-500 font-bold text-slate-950"
                : "text-slate-400 hover:text-slate-200 dark:text-slate-500"
            }`}
          >
            {t("dashboard.pie_by_asset")}
          </button>
        </div>

        {slices.length === 0 ? (
          <div className="flex h-52 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
            {t("dashboard.no_allocation")}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <svg
                viewBox="0 0 140 140"
                className="h-40 w-40 -rotate-90"
                aria-label={t("dashboard.capital_composition")}
              >
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="18"
                  className="text-slate-700/40 dark:text-slate-300/40"
                />
                {slices.map((slice) => {
                  const fraction = total > 0 ? slice.value / total : 0;
                  const dash = fraction * circumference;
                  const dashOffset = -offset * circumference;
                  offset += fraction;
                  return (
                    <circle
                      key={slice.key}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth="18"
                      strokeDasharray={`${dash} ${circumference - dash}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="butt"
                    >
                      <title>{`${slice.label}: ${slice.weight.toFixed(1)}%`}</title>
                    </circle>
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[10px] uppercase tracking-widest text-slate-400 dark:text-slate-500">
                  {t("dashboard.total")}
                </span>
                <span className="text-sm font-bold text-slate-100 dark:text-slate-900">
                  {formatMoney(total, currency, locale)}
                </span>
              </div>
            </div>

            <div className="w-full space-y-2">
              {slices.map((slice) => (
                <div key={slice.key} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate text-slate-300 dark:text-slate-700">
                      {slice.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                    <span className="text-slate-200 dark:text-slate-800">
                      {formatMoney(slice.value, currency, locale)}
                    </span>
                    <span className="w-10 text-right text-slate-400 dark:text-slate-500">
                      {slice.weight.toFixed(1)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-1 text-center text-[10px] text-slate-400 dark:text-slate-500">
              {t("dashboard.composition_hint")}
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ─── Best & worst trades ────────── */
function TopTradesTable({ trades }: { trades: TradeStat[] }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";

  return (
    <Panel title={t("dashboard.top_trades")}>
      {trades.length === 0 ? (
        <div className="flex h-32 items-center justify-center px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {t("dashboard.no_trades")}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-700/40 text-[10px] uppercase tracking-widest text-slate-400 dark:border-slate-300/30 dark:text-slate-500">
                <th className="px-4 py-2.5">{t("dashboard.col_symbol")}</th>
                <th className="px-4 py-2.5">{t("dashboard.col_side")}</th>
                <th className="px-4 py-2.5">{t("dashboard.col_status")}</th>
                <th className="px-4 py-2.5">{t("dashboard.col_closed")}</th>
                <th className="px-4 py-2.5 text-right">{t("dashboard.col_return")}</th>
                <th className="px-4 py-2.5 text-right">{t("dashboard.col_pnl")}</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((trade, i) => {
                const net = asNumber(trade.net_pnl);
                return (
                  <tr
                    key={`${trade.symbol}-${i}`}
                    className="border-b border-slate-800/60 last:border-0 hover:bg-slate-800/30 dark:border-slate-300/20 dark:hover:bg-slate-200/40"
                  >
                    <td className="px-4 py-2.5 font-semibold text-teal-300 dark:text-teal-800">{trade.symbol}</td>
                    <td className="px-4 py-2.5 uppercase text-slate-400 dark:text-slate-500">{trade.side}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide ${
                          trade.status === "close"
                            ? "bg-slate-600/40 text-slate-300 dark:bg-slate-300/60 dark:text-slate-700"
                            : "bg-teal-500/15 text-teal-300 dark:bg-teal-500/20 dark:text-teal-800"
                        }`}
                      >
                        {trade.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-400 dark:text-slate-500">{trade.closed_date ?? "—"}</td>
                    <td className={`px-4 py-2.5 text-right tabular-nums ${pnlTone(trade.return_pct)}`}>
                      {formatPct(trade.return_pct)}
                    </td>
                    <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${pnlTone(net)}`}>
                      {formatSignedMoney(net, undefined, locale)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ─── Advanced Expectancy & Edge Panel ── */
function TradingEdgePanel({ kpis }: { kpis: DashboardKpis }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  const currency = kpis?.kpi_currency;

  const wins = kpis?.wins || 0;
  const losses = kpis?.losses || 0;
  const total = wins + losses;

  const winRate = total > 0 ? wins / total : 0;
  const lossRate = total > 0 ? losses / total : 0;

  const avgWin = asNumber(kpis?.avg_win);
  const avgLoss = Math.abs(asNumber(kpis?.avg_loss));

  // Expectancy = (WinRate * AvgWin) - (LossRate * AvgLoss)
  const expectancy = total > 0 ? (winRate * avgWin) - (lossRate * avgLoss) : 0;

  // Payoff Ratio = AvgWin / AvgLoss
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 99 : 0;

  // Profit Factor
  const pf = asNumber(kpis?.profit_factor);
  const pfText = pf > 0 && asNumber(kpis?.gross_losses) === 0 ? "∞" : pf.toFixed(2);

  // Max Drawdown & Peak from portfolio_history
  const history = kpis?.portfolio_history || [];
  let peak = 0;
  let maxDrawdownPct = 0;
  for (const p of history) {
    const val = p.value;
    if (val > peak) peak = val;
    if (peak > 0) {
      const dd = ((val - peak) / peak) * 100;
      if (dd < maxDrawdownPct) maxDrawdownPct = dd;
    }
  }

  // Kelly Criterion fraction (percentage)
  const kelly = payoffRatio > 0 ? (winRate - ((1 - winRate) / payoffRatio)) * 100 : 0;

  return (
    <Panel
      title={t("dashboard.advanced_edge_title")}
      className="xl:col-span-2"
    >
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-800 dark:divide-slate-200 p-2">
        {/* 1. Expectancy */}
        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t("dashboard.expectancy")}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                expectancy > 0
                  ? "bg-teal-500/15 text-teal-300 dark:bg-teal-100 dark:text-teal-800"
                  : expectancy < 0
                    ? "bg-red-500/15 text-red-300 dark:bg-red-100 dark:text-red-800"
                    : "bg-slate-800 text-slate-400 dark:bg-slate-200 dark:text-slate-600"
              }`}
            >
              {expectancy > 0 ? "+ Edge" : expectancy < 0 ? "- Edge" : "Neutro"}
            </span>
          </div>
          <div className={`text-xl font-bold tabular-nums ${pnlTone(expectancy)}`}>
            {formatSignedMoney(expectancy, currency, locale)}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t("dashboard.expectancy_sub")}
          </p>
        </div>

        {/* 2. Payoff Ratio */}
        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t("dashboard.payoff_ratio")}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
              W/L
            </span>
          </div>
          <div className={`text-xl font-bold tabular-nums ${payoffRatio >= 1.5 ? "text-teal-300 dark:text-teal-700" : payoffRatio >= 1 ? "text-slate-100 dark:text-slate-800" : "text-amber-400 dark:text-amber-600"}`}>
            {total > 0 && avgLoss > 0 ? `${payoffRatio.toFixed(2)} : 1` : total > 0 ? `${avgWin.toFixed(2)} : 0` : "—"}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t("dashboard.payoff_sub")}
          </p>
        </div>

        {/* 3. Max Drawdown */}
        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t("dashboard.max_drawdown")}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
              Peak
            </span>
          </div>
          <div className={`text-xl font-bold tabular-nums ${maxDrawdownPct <= -20 ? "text-red-400 dark:text-red-600" : maxDrawdownPct <= -10 ? "text-amber-400 dark:text-amber-600" : "text-slate-100 dark:text-slate-800"}`}>
            {history.length > 0 ? `${maxDrawdownPct.toFixed(2)}%` : "0.00%"}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
            {peak > 0 ? `Picco: ${formatMoney(peak, currency, locale)}` : t("dashboard.max_drawdown_sub")}
          </p>
        </div>

        {/* 4. Profit Factor & Kelly */}
        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Profit Factor
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
              {pf >= 1 ? t("dashboard.profitable") : t("dashboard.in_loss")}
            </span>
          </div>
          <div className={`text-xl font-bold tabular-nums ${pf >= 1.5 ? "text-teal-300 dark:text-teal-700" : pf >= 1 ? "text-slate-100 dark:text-slate-800" : "text-red-400 dark:text-red-600"}`}>
            {total > 0 ? pfText : "—"}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
            {kelly > 0 ? t("dashboard.kelly_sizing", { pct: kelly.toFixed(1) }) : t("dashboard.gross_profit_loss")}
          </p>
        </div>
      </div>
    </Panel>
  );
}

function QuantRiskPanel({ metrics }: { metrics: StrategyHealthMetrics | null | undefined }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  if (!metrics) return null;

  const verdictBadge =
    metrics.verdict === "edge looks real"
      ? {
          label: t("dashboard.quant_verdict_real"),
          cls: "bg-teal-500/15 text-teal-300 dark:bg-teal-100 dark:text-teal-800",
        }
      : metrics.verdict === "promising but unproven"
        ? {
            label: t("dashboard.quant_verdict_promising"),
            cls: "bg-amber-500/15 text-amber-300 dark:bg-amber-100 dark:text-amber-800",
          }
        : {
            label: t("dashboard.quant_verdict_none"),
            cls: "bg-slate-800 text-slate-400 dark:bg-slate-200 dark:text-slate-600",
          };

  const fmtPct = (v: number) =>
    `${(v * 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

  return (
    <Panel
      title={t("dashboard.quant_risk_title")}
      aside={
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_obs_label", { count: metrics.n_obs })}
          </span>
          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${verdictBadge.cls}`}>
            {verdictBadge.label}
          </span>
        </div>
      }
    >
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-800 dark:divide-slate-200 p-2">
        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_sharpe")}
          </div>
          <div className={`text-xl font-bold tabular-nums ${metrics.sharpe >= 1 ? "text-teal-300 dark:text-teal-700" : metrics.sharpe > 0 ? "text-slate-100 dark:text-slate-800" : "text-red-400 dark:text-red-600"}`}>
            {metrics.sharpe.toFixed(2)}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_sharpe_sub", {
              lo: metrics.sharpe_t_stat_autocorr.toFixed(2),
              psr: `${(metrics.psr * 100).toFixed(1)}%`,
            })}
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {t("dashboard.max_drawdown")}
          </div>
          <div className="text-xl font-bold tabular-nums text-red-400 dark:text-red-600">
            -{fmtPct(metrics.max_drawdown)}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_mdd_sub", { days: metrics.longest_drawdown_periods })}
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_var_es")}
          </div>
          <div className="text-xl font-bold tabular-nums text-amber-300 dark:text-amber-700">
            {fmtPct(metrics.historical_var)} / {fmtPct(metrics.historical_es)}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_var_es_sub", {
              pvar: fmtPct(metrics.parametric_var),
              pes: fmtPct(metrics.parametric_es),
            })}
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_half_kelly")}
          </div>
          <div className={`text-xl font-bold tabular-nums ${metrics.kelly_half > 0 ? "text-teal-300 dark:text-teal-700" : "text-slate-400 dark:text-slate-500"}`}>
            {metrics.kelly_half > 0 ? `${metrics.kelly_half.toFixed(2)}x` : "0.00x"}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {t("dashboard.quant_full_kelly_sub", { full: metrics.kelly_full.toFixed(2) })}
          </p>
        </div>
      </div>
    </Panel>
  );
}

/* ─── Best & Worst Trades Highlight ── */
function BestWorstTradesPanel({
  bestTrade,
  worstTrade,
  currency,
}: {
  bestTrade: TradeStat | null | undefined;
  worstTrade: TradeStat | null | undefined;
  currency?: string;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";

  return (
    <Panel title={t("dashboard.top_trades")} className="xl:col-span-1">
      {!bestTrade && !worstTrade ? (
        <div className="flex h-44 items-center justify-center p-6 text-center text-xs text-slate-400 dark:text-slate-500">
          {t("dashboard.no_best_worst")}
        </div>
      ) : (
        <div className="p-3.5 space-y-2.5">
          {/* Best Trade */}
          {bestTrade ? (
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-3 dark:border-teal-300/60 dark:bg-teal-50/50">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-400 dark:text-teal-700">
                  <span>🏆</span>
                  <span>{t("dashboard.best_trade")}</span>
                </span>
                <span className="rounded-md border border-teal-500/40 bg-teal-500/10 px-2 py-0.5 text-xs font-bold text-teal-300 dark:text-teal-800">
                  {formatPct(bestTrade.return_pct)}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <div className="flex items-center gap-2">
                  <Link
                    to={`/assets?search=${encodeURIComponent(bestTrade.symbol)}`}
                    className="text-base font-extrabold text-teal-300 hover:text-teal-200 dark:text-teal-800 dark:hover:text-teal-700 hover:underline transition-colors"
                    title={t("assets.view_asset")}
                  >
                    {bestTrade.symbol}
                  </Link>
                  {bestTrade.id && (
                    <Link
                      to={`/trades/${bestTrade.id}`}
                      className="rounded bg-teal-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-teal-300 hover:bg-teal-500/30 dark:bg-teal-100 dark:text-teal-800 hover:underline"
                      title={t("trades.view_detail")}
                    >
                      #{bestTrade.id}
                    </Link>
                  )}
                  <span className="text-xs font-semibold uppercase text-slate-400 dark:text-slate-500">{bestTrade.side}</span>
                </div>
                <span className="text-lg font-bold tabular-nums text-teal-300 dark:text-teal-700">
                  {formatSignedMoney(bestTrade.net_pnl, currency, locale)}
                </span>
              </div>
              {bestTrade.closed_date && (
                <div className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  {bestTrade.closed_date}
                </div>
              )}
            </div>
          ) : null}

          {/* Worst Trade */}
          {worstTrade ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 dark:border-red-300/60 dark:bg-red-50/50">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-red-400 dark:text-red-600">
                  <span>⚠️</span>
                  <span>{t("dashboard.worst_trade")}</span>
                </span>
                <span className="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-xs font-bold text-red-400 dark:text-red-700">
                  {formatPct(worstTrade.return_pct)}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <div className="flex items-center gap-2">
                  <Link
                    to={`/assets?search=${encodeURIComponent(worstTrade.symbol)}`}
                    className="text-base font-extrabold text-red-300 hover:text-red-200 dark:text-red-800 dark:hover:text-red-700 hover:underline transition-colors"
                    title={t("assets.view_asset")}
                  >
                    {worstTrade.symbol}
                  </Link>
                  {worstTrade.id && (
                    <Link
                      to={`/trades/${worstTrade.id}`}
                      className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300 hover:bg-red-500/30 dark:bg-red-100 dark:text-red-800 hover:underline"
                      title={t("trades.view_detail")}
                    >
                      #{worstTrade.id}
                    </Link>
                  )}
                  <span className="text-xs font-semibold uppercase text-slate-400 dark:text-slate-500">{worstTrade.side}</span>
                </div>
                <span className="text-lg font-bold tabular-nums text-red-400 dark:text-red-600">
                  {formatSignedMoney(worstTrade.net_pnl, currency, locale)}
                </span>
              </div>
              {worstTrade.closed_date && (
                <div className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  {worstTrade.closed_date}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/* ─── Page ───────────────────────── */
export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "it" ? "it-IT" : "en-US";
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["kpis"],
    queryFn: dashboardKpis,
    staleTime: 60 * 1000,
  });
  const { data: userPreferences } = useQuery({
    queryKey: ["user-preferences"],
    queryFn: () =>
      api<{
        preferences?: {
          dashboard?: {
            chart_asset_filter?: "all" | "portfolio" | "trades";
          };
        };
      }>("/api/auth/preferences"),
  });
  const defaultChartFilter =
    (userPreferences?.preferences?.dashboard?.chart_asset_filter as ChartAssetFilter) || "all";

  const currency = data?.kpi_currency;

  const currentWeekPnl = useMemo(() => {
    const now = new Date();
    const currentDay = now.getDay() || 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - currentDay + 1);
    monday.setHours(0, 0, 0, 0);
    const mondayIso = monday.toISOString().slice(0, 10);

    const currentYear = now.getFullYear();
    const target = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const dayNr = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - dayNr);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    const currentWeekNr = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    const currentWeekKey = `${currentYear}-W${String(currentWeekNr).padStart(2, "0")}`;

    if (data?.weekly_pnl) {
      const found = data.weekly_pnl.find((w) => w.week === currentWeekKey);
      if (found) return asNumber(found.realized);
    }

    if (data?.all_assets_daily_pnl) {
      return data.all_assets_daily_pnl
        .filter((p) => p.date >= mondayIso)
        .reduce((sum, p) => sum + asNumber(p.day_pnl), 0);
    }
    return 0;
  }, [data]);

  const heroCards = [
    {
      label: t("dashboard.cards.total_pnl"),
      value: formatSignedMoney(data?.total_pnl, currency, locale),
      tone: pnlTone(asNumber(data?.total_pnl)),
      caption: t("dashboard.caption_realized_unrealized"),
      hero: true,
    },
    {
      label: t("dashboard.cards.realized_pnl"),
      value: formatSignedMoney(data?.realized_pnl, currency, locale),
      tone: pnlTone(asNumber(data?.realized_pnl)),
      caption:
        asNumber(data?.holding_realized_pnl) !== 0
          ? `${t("dashboard.caption_realized")} · ${t("dashboard.cards.portfolio_exits")}: ${formatSignedMoney(data?.holding_realized_pnl, currency, locale)}`
          : t("dashboard.caption_realized"),
    },
    {
      label: t("dashboard.cards.weekly_pnl"),
      value: formatSignedMoney(currentWeekPnl, currency, locale),
      tone: pnlTone(currentWeekPnl),
      caption: t("dashboard.cards.current_week"),
    },
    {
      label: t("dashboard.cards.unrealized_pnl"),
      value: formatSignedMoney(data?.unrealized_pnl, currency, locale),
      tone: pnlTone(asNumber(data?.unrealized_pnl)),
      caption: t("dashboard.caption_mtm"),
    },
    {
      label: t("dashboard.cards.win_rate"),
      value: `${Math.round(asNumber(data?.win_rate))}%`,
      tone: "text-slate-100 dark:text-slate-800",
      caption: `${data?.wins ?? 0} ${t("dashboard.wins_short")} · ${data?.losses ?? 0} ${t("dashboard.losses_short")}`,
    },
  ];

  const hasGovTax = asNumber(data?.capital_gain_tax_gov) > 0;
  const hasStdTax = asNumber(data?.capital_gain_tax_standard) > 0;
  const taxCaption =
    hasGovTax || hasStdTax
      ? `${t("dashboard.cards.tax_std")}: ${formatMoney(data?.capital_gain_tax_standard, data?.capital_gain_currency, locale)} · ${t("dashboard.cards.tax_gov")}: ${formatMoney(data?.capital_gain_tax_gov, data?.capital_gain_currency, locale)}`
      : t("dashboard.cards.tax_hint");

  const hasGovLoss = asNumber(data?.capital_gain_loss_gov) > 0;
  const minusCaption = hasGovLoss
    ? `${t("dashboard.cards.nominal_loss")}: ${formatMoney(data?.capital_gain_loss_nominal, data?.capital_gain_currency, locale)} (${t("dashboard.cards.weighted_offset")})`
    : undefined;

  const compactCards = [
    { label: t("dashboard.cards.trades"), value: String(data?.trade_count ?? 0) },
    { label: t("dashboard.cards.open"), value: String(data?.open_positions ?? 0) },
    {
      label: t("dashboard.cards.capital_gain_tax"),
      value: formatMoney(data?.capital_gain_tax_estimate, data?.capital_gain_currency, locale),
      caption: taxCaption,
    },
    {
      label: t("dashboard.cards.minus_offsets"),
      value: formatMoney(data?.capital_gain_loss_offset, data?.capital_gain_currency, locale),
      caption: minusCaption,
    },
  ];

  const lastSnapshotDate =
    data?.portfolio_history?.length
      ? data.portfolio_history[data.portfolio_history.length - 1].date
      : data?.equity_curve?.length
        ? data.equity_curve[data.equity_curve.length - 1].date
        : null;

  return (
    <div className="space-y-5">
      <div className="fade-up flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("dashboard.title")}</h1>
          <p className="text-sm text-slate-400 dark:text-slate-500">{t("dashboard.subtitle")}</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
          {isFetching && !isLoading && (
            <span className="flex items-center gap-1.5 text-teal-400 dark:text-teal-600">
              <span className="inline-block h-2 w-2 rounded-full bg-teal-400 animate-ping" />
              <span>{t("dashboard.syncing")}</span>
            </span>
          )}
          {lastSnapshotDate && (
            <div>
              {t("dashboard.updated")}{" "}
              <span className="tabular-nums text-slate-300 dark:text-slate-700">{lastSnapshotDate}</span>
            </div>
          )}
        </div>
      </div>

      {isLoading ? (
        <DashboardSkeleton />
      ) : (
        <div className="fade-up space-y-5">
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {heroCards.map((card, i) => (
              <KpiCard key={card.label} {...card} delay={i * 60} />
            ))}
          </section>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {compactCards.map((card, i) => (
              <KpiCard
                key={card.label}
                label={card.label}
                value={card.value}
                caption={card.caption}
                tone="text-slate-100 dark:text-slate-800"
                delay={120 + i * 60}
              />
            ))}
          </section>

          <section className="grid gap-4 xl:grid-cols-3">
            <EquityChartPanel
              data={data?.portfolio_history ?? []}
              currency={currency}
              defaultFilter={defaultChartFilter}
            />
            <OutcomeDonut kpis={data as DashboardKpis} />
          </section>

          <section className="grid gap-4 xl:grid-cols-3">
            <TradingEdgePanel kpis={data as DashboardKpis} />
            <BestWorstTradesPanel
              bestTrade={data?.best_trade}
              worstTrade={data?.worst_trade}
              currency={currency}
            />
          </section>

          <QuantRiskPanel metrics={data?.risk_metrics} />

          <section className="grid gap-4 xl:grid-cols-3">
            <PeriodicPnlBars
              monthly={data?.monthly_pnl ?? []}
              weekly={data?.weekly_pnl ?? []}
              daily={data?.all_assets_daily_pnl ?? []}
            />
            <AllAssetsDailyPnlPanel data={data?.all_assets_daily_pnl ?? []} />
            <AllocationPanel allocation={data?.asset_allocation ?? []} classes={data?.asset_classes ?? []} />
            <AllocationPiePanel
              allocation={data?.asset_allocation ?? []}
              classes={data?.asset_classes ?? []}
              currency={currency}
            />
          </section>

          <TopTradesTable trades={data?.top_trades ?? []} />
        </div>
      )}
    </div>
  );
}