import { useMemo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Exchange } from "../lib/api";

// ── helpers ──────────────────────────────────────────────────────────────────

/** Parse "HH:MM" → minutes since midnight */
function parseHHMM(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Convert a HH:MM time that is expressed in `srcTz` to minutes-since-midnight
 * in `dstTz`, using today's date as the reference.
 * Returns a value in [0, 1440) but may momentarily exceed 1440 or go negative
 * for cross-midnight sessions — we normalise to [0, 1440) with mod.
 */
function convertTz(hhmm: string, srcTz: string, dstTz: string): number {
  const today = new Date();
  const [h, m] = hhmm.split(":").map(Number);

  // Build a Date that represents hhmm in srcTz (today)
  const srcDateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
  const srcDate = new Date(srcDateStr + "Z"); // treat as UTC momentarily

  // Shift by the offset difference between srcTz and UTC to get a real UTC instant
  const srcOffset = getTzOffsetMinutes(srcTz, today);
  const utcMs = srcDate.getTime() - srcOffset * 60_000;

  // Now convert to dstTz
  const dstOffset = getTzOffsetMinutes(dstTz, today);
  const dstMinutes = (utcMs / 60_000 + dstOffset) % (24 * 60);
  return (dstMinutes + 24 * 60) % (24 * 60); // normalise to [0,1440)
}

/** Get the UTC offset (in minutes) for a given IANA timezone at a given Date */
function getTzOffsetMinutes(tz: string, date: Date): number {
  try {
    // Use Intl to find the UTC offset by comparing localised hour/minute parts
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "numeric",
      hour12: false,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
    const localMs = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) === 24 ? 0 : Number(parts.hour),
      Number(parts.minute),
    );
    return (localMs - date.getTime()) / 60_000;
  } catch {
    return 0;
  }
}

/** Current time in user's timezone as minutes since midnight */
function nowMinutesInTz(tz: string): number {
  const now = new Date();
  const offset = getTzOffsetMinutes(tz, now);
  const utcMs = now.getTime();
  const localMs = utcMs + offset * 60_000;
  const midnight = Math.floor(localMs / (24 * 60 * 60_000)) * 24 * 60 * 60_000;
  return (localMs - midnight) / 60_000;
}

// ── holiday / weekend helpers ─────────────────────────────────────────────

/** Fixed global holidays (month 1-indexed, day) */
const GLOBAL_HOLIDAYS: Array<[number, number]> = [
  [1, 1],   // New Year
  [8, 15],  // Ferragosto / Assumption Day
  [12, 25], // Christmas
];

/**
 * Return true if the given date (in the exchange's timezone) is a
 * weekend (Sat/Sun) or a known global holiday.
 * Exchanges with 23/5 extended hours open on Sunday evening (e.g. 21:00 ET).
 */
function isHolidayOrWeekend(tz: string, allowSundayOpen = false): boolean {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "numeric",
    day: "numeric",
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const weekday = parts.weekday; // "Sat" | "Sun" | ...
  if (weekday === "Sat") return true;
  if (weekday === "Sun" && !allowSundayOpen) return true;
  const month = Number(parts.month);
  const day = Number(parts.day);
  return GLOBAL_HOLIDAYS.some(([m, d]) => m === month && d === day);
}

function computeSessionWindow(
  openHHMM: string,
  closeHHMM: string,
  srcTz: string,
  dstTz: string,
  nowMin: number,
): { startRel: number; endRel: number } {
  const openMin = convertTz(openHHMM, srcTz, dstTz);
  let closeMin = convertTz(closeHHMM, srcTz, dstTz);
  // Handle sessions that cross midnight: if close <= open, push close by 1440
  if (closeMin <= openMin) closeMin += WINDOW_MINUTES;

  let startRel = openMin - nowMin;
  let endRel = closeMin - nowMin;
  // Bring into window: if session ended before now, shift forward by 1440
  if (endRel <= 0) {
    startRel += WINDOW_MINUTES;
    endRel += WINDOW_MINUTES;
  }
  return { startRel, endRel };
}


type MarketBar = {
  exchange: Exchange;
  /** start minutes relative to "window zero" (now), in [0, 1440) */
  startRel: number;
  /** end minutes relative to window zero, may be > 1440 for multi-day */
  endRel: number;
  extStartRel: number | null;
  extEndRel: number | null;
  isOpen: boolean;
  isExtendedOpen: boolean;
  opensIn: number | null; // minutes until open (if upcoming within 24h)
  isTodayClosed: boolean; // weekend or global holiday
};

// ── main component ───────────────────────────────────────────────────────────

interface MarketGanttProps {
  exchanges: Exchange[];
  userTimezone: string;
}

const WINDOW_MINUTES = 24 * 60;
const FALLBACK_TZ = "Europe/Rome"; // Directa seed times are in CET/CEST
const GROUP_TOLERANCE_MIN = 5;

type MarketGroup = {
  id: string;
  label: string;
  items: MarketBar[];
  startRel: number;
  endRel: number;
  extStartRel: number | null;
  extEndRel: number | null;
  isOpen: boolean;
  isExtendedOpen: boolean;
  opensIn: number | null;
  isTodayClosed: boolean;
};

function canJoinGroup(a: MarketBar, b: MarketBar): boolean {
  if (a.isTodayClosed !== b.isTodayClosed) return false;
  if (Math.abs(a.startRel - b.startRel) > GROUP_TOLERANCE_MIN) return false;
  if (Math.abs(a.endRel - b.endRel) > GROUP_TOLERANCE_MIN) return false;
  if ((a.extStartRel === null) !== (b.extStartRel === null)) return false;
  if (a.extStartRel !== null && b.extStartRel !== null) {
    if (Math.abs(a.extStartRel - b.extStartRel) > GROUP_TOLERANCE_MIN) return false;
    if (Math.abs((a.extEndRel ?? 0) - (b.extEndRel ?? 0)) > GROUP_TOLERANCE_MIN) return false;
  }
  return true;
}

function buildGroupLabel(items: MarketBar[]): string {
  if (items.length === 1) return items[0].exchange.name;
  if (items.length === 2) return `${items[0].exchange.name} · ${items[1].exchange.name}`;
  return `${items[0].exchange.name} +${items.length - 1}`;
}

function groupMarketBars(bars: MarketBar[]): MarketGroup[] {
  const clusters: MarketBar[][] = [];
  for (const bar of bars) {
    const match = clusters.find((cluster) => canJoinGroup(cluster[0], bar));
    if (match) {
      match.push(bar);
    } else {
      clusters.push([bar]);
    }
  }
  return clusters.map((items) => {
    const first = items[0];
    const startRel = Math.min(...items.map((i) => i.startRel));
    const endRel = Math.max(...items.map((i) => i.endRel));
    const hasExt = first.extStartRel !== null;
    const extStartRel = hasExt ? Math.min(...items.map((i) => i.extStartRel!)) : null;
    const extEndRel = hasExt ? Math.max(...items.map((i) => i.extEndRel!)) : null;
    return {
      id: items.map((i) => i.exchange.id).join("-"),
      label: buildGroupLabel(items),
      items,
      startRel,
      endRel,
      extStartRel,
      extEndRel,
      isOpen: items.some((i) => i.isOpen),
      isExtendedOpen: items.some((i) => i.isExtendedOpen),
      opensIn: first.opensIn,
      isTodayClosed: items.every((i) => i.isTodayClosed),
    };
  });
}

export function MarketGantt({ exchanges, userTimezone }: MarketGanttProps) {
  const { t } = useTranslation();
  const [tick, setTick] = useState(0);
  const [grouped, setGrouped] = useState(true);
  const [selectedGroup, setSelectedGroup] = useState<MarketGroup | null>(null);

  // Refresh every minute so the "now" line and open status update
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  // Close group detail modal on Escape
  useEffect(() => {
    if (!selectedGroup) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedGroup(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedGroup]);

  const nowMin = useMemo(() => nowMinutesInTz(userTimezone), [userTimezone, tick]);

  const bars = useMemo<MarketBar[]>(() => {
    return exchanges
      .filter((e) => e.open_time && e.close_time)
      .map((e) => {
        const srcTz = e.timezone || FALLBACK_TZ;
        const hasExtended = Boolean(e.extended_open_time && e.extended_close_time);

        // Check if today is a holiday/weekend in the exchange's own timezone
        const isTodayClosed = e.closed_on_weekends && isHolidayOrWeekend(srcTz, hasExtended);

        const { startRel, endRel } = computeSessionWindow(
          e.open_time!,
          e.close_time!,
          srcTz,
          userTimezone,
          nowMin,
        );

        let extStartRel: number | null = null;
        let extEndRel: number | null = null;
        if (hasExtended) {
          const ext = computeSessionWindow(
            e.extended_open_time!,
            e.extended_close_time!,
            srcTz,
            userTimezone,
            nowMin,
          );
          extStartRel = ext.startRel;
          extEndRel = ext.endRel;
        }

        const isOpen = !isTodayClosed && startRel <= 0 && endRel > 0;
        const isExtendedOpen =
          !isTodayClosed && !isOpen && extStartRel !== null && extEndRel !== null && extStartRel <= 0 && extEndRel > 0;
        const opensIn = !isTodayClosed && !isOpen && startRel > 0 && startRel <= WINDOW_MINUTES ? startRel : null;

        return {
          exchange: e,
          startRel,
          endRel,
          extStartRel,
          extEndRel,
          isOpen,
          isExtendedOpen,
          opensIn,
          isTodayClosed,
        };
      })
      .sort((a, b) => {
        // Core open first, then extended open, then by start time
        if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
        if (a.isExtendedOpen !== b.isExtendedOpen) return a.isExtendedOpen ? -1 : 1;
        return a.startRel - b.startRel;
      });
  }, [exchanges, nowMin, userTimezone, tick]);

  const rows = useMemo<MarketGroup[]>(() => {
    if (grouped) return groupMarketBars(bars);
    return bars.map((bar) => ({
      id: String(bar.exchange.id),
      label: bar.exchange.name,
      items: [bar],
      startRel: bar.startRel,
      endRel: bar.endRel,
      extStartRel: bar.extStartRel,
      extEndRel: bar.extEndRel,
      isOpen: bar.isOpen,
      isExtendedOpen: bar.isExtendedOpen,
      opensIn: bar.opensIn,
      isTodayClosed: bar.isTodayClosed,
    }));
  }, [bars, grouped]);

  // Build hour labels: 24 labels starting from the current hour
  const hourLabels = useMemo(() => {
    const nowDate = new Date();
    const offsetMin = getTzOffsetMinutes(userTimezone, nowDate);
    const localMs = nowDate.getTime() + offsetMin * 60_000;
    const currentHour = Math.floor(localMs / (60 * 60_000)) % 24;
    return Array.from({ length: 25 }, (_, i) => (currentHour + i) % 24);
  }, [nowMin, userTimezone]);

  if (bars.length === 0) {
    return (
      <div className="rounded border border-slate-700/60 bg-slate-900/40 px-6 py-10 text-center text-sm text-slate-400 dark:text-slate-600">
        {t("calendar.markets_empty")}
      </div>
    );
  }

  /** Convert relative minutes → percentage of the 24-hour window */
  const pct = (rel: number) =>
    `${Math.max(0, Math.min(100, (rel / WINDOW_MINUTES) * 100)).toFixed(3)}%`;

  return (
    <div className="space-y-3">
      {/* Timezone info bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {t("calendar.markets_tz_label")}:{" "}
            <span className="font-medium text-slate-200 dark:text-slate-900">{userTimezone}</span>
          </span>
          <span className="text-slate-600 dark:text-slate-400">|</span>
          <span>{t("calendar.markets_now")}:{" "}
            <span className="font-medium text-teal-400 dark:text-teal-700">
              {new Intl.DateTimeFormat("default", {
                timeZone: userTimezone,
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              }).format(new Date())}
            </span>
          </span>
          <span className="text-slate-600 dark:text-slate-400">|</span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-teal-500/80" />
            {t("calendar.markets_open")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500/35 border border-amber-500/60" />
            {t("calendar.markets_extended")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-sky-500/70" />
            {t("calendar.markets_upcoming")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-600/80" />
            {t("calendar.markets_closed")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-rose-900/60 border border-rose-700/50" />
            {t("calendar.markets_holiday")}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setGrouped((g) => !g)}
          className="rounded border border-slate-700/80 bg-slate-800/60 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-teal-500/60 hover:text-teal-300 dark:border-slate-300 dark:bg-slate-100 dark:text-slate-700 transition-colors"
        >
          {grouped ? t("calendar.markets_view_individual") : t("calendar.markets_view_grouped")}
        </button>
      </div>

      {/* Gantt chart */}
      <div className="overflow-x-auto rounded border border-slate-700/60 bg-slate-900/40 dark:bg-white/60 p-4">
        {/* Hour ruler */}
        <div className="mb-2 flex">
          {/* Label column spacer */}
          <div className="w-44 shrink-0" />
          {/* 24 hour ticks */}
          <div className="relative flex-1">
            <div className="flex">
              {hourLabels.slice(0, 24).map((h, i) => (
                <div key={i} className="flex-1 text-center text-[10px] text-slate-500 dark:text-slate-400">
                  {String(h).padStart(2, "0")}:00
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Grid lines + bars */}
        <div className="relative space-y-1.5">
          {/* Vertical grid lines */}
          <div className="pointer-events-none absolute inset-0 flex" aria-hidden>
            <div className="w-44 shrink-0" />
            <div className="relative flex-1">
              {hourLabels.slice(0, 25).map((_, i) => (
                <div
                  key={i}
                  className="absolute top-0 h-full border-l border-slate-700/40 dark:border-slate-300/30"
                  style={{ left: `${((i / 24) * 100).toFixed(3)}%` }}
                />
              ))}
              {/* Now line */}
              <div
                className="absolute top-0 h-full border-l-2 border-rose-500/80"
                style={{ left: "0%" }}
                title={t("calendar.markets_now")}
              />
            </div>
          </div>

          {rows.map((group) => {
            const clampedStart = Math.max(0, group.startRel);
            const clampedEnd = Math.min(WINDOW_MINUTES, group.endRel);
            const visible = clampedEnd > clampedStart;

            const extClampedStart = group.extStartRel !== null ? Math.max(0, group.extStartRel) : 0;
            const extClampedEnd = group.extEndRel !== null ? Math.min(WINDOW_MINUTES, group.extEndRel) : 0;
            const extVisible = group.extStartRel !== null && extClampedEnd > extClampedStart;

            const primaryEx = group.items[0].exchange;
            const tzLabel = primaryEx.timezone || FALLBACK_TZ;
            const extTitle =
              primaryEx.extended_open_time && primaryEx.extended_close_time
                ? ` | 23/5: ${primaryEx.extended_open_time} – ${primaryEx.extended_close_time}`
                : "";
            const namesTooltip = group.items.map((i) => i.exchange.name).join(", ");
            const fullTitle = `${namesTooltip}\n${primaryEx.open_time} – ${primaryEx.close_time}${extTitle} (${tzLabel})`;

            const color = group.isTodayClosed
              ? "bg-rose-900/50 dark:bg-rose-800/40 border border-rose-700/40"
              : group.isOpen
              ? "bg-teal-500/75 dark:bg-teal-600/80"
              : group.opensIn !== null && group.opensIn <= 120
              ? "bg-sky-500/65 dark:bg-sky-600/70"
              : "bg-slate-600/60 dark:bg-slate-400/50";

            const opensInLabel =
              group.opensIn !== null
                ? group.opensIn < 60
                  ? `${Math.round(group.opensIn)}min`
                  : `${(group.opensIn / 60).toFixed(1).replace(".0", "")}h`
                : null;

            return (
              <div
                key={group.id}
                onClick={() => setSelectedGroup(group)}
                role="button"
                tabIndex={0}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    setSelectedGroup(group);
                  }
                }}
                title={fullTitle}
                className="group flex cursor-pointer items-center gap-0 rounded-sm hover:bg-slate-800/40 dark:hover:bg-slate-200/50 transition-colors"
              >
                {/* Exchange / Group label */}
                <div className="flex w-44 shrink-0 items-center justify-end gap-1.5 pr-3 text-right">
                  <span className="truncate text-xs font-medium text-slate-200 group-hover:text-teal-300 dark:text-slate-900 dark:group-hover:text-teal-700">
                    {group.label}
                  </span>
                  {group.items.length === 1 && primaryEx.suffix && (
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      .{primaryEx.suffix}
                    </span>
                  )}
                  {group.items.length > 1 && (
                    <span className="shrink-0 rounded bg-slate-700/80 px-1.5 py-0.5 text-[10px] font-semibold text-teal-300 dark:bg-slate-200 dark:text-teal-800">
                      {group.items.length}
                    </span>
                  )}
                </div>

                {/* Bar track */}
                <div className="relative h-7 flex-1 rounded-sm bg-slate-800/40 dark:bg-slate-200/40">
                  {group.isTodayClosed ? (
                    // Full-width holiday/weekend bar
                    <div className={`absolute inset-y-0.5 left-0 right-0 rounded ${color} flex items-center`}>
                      <span className="px-2 text-[10px] font-medium text-rose-300/80 dark:text-rose-700/80">
                        {t("calendar.markets_holiday")}
                      </span>
                    </div>
                  ) : (
                    <>
                      {extVisible && (
                        <div
                          className="absolute top-1 h-5 rounded border border-amber-500/50 bg-amber-500/20 dark:bg-amber-400/25 flex items-center overflow-hidden transition-all"
                          style={{
                            left: pct(extClampedStart),
                            width: pct(extClampedEnd - extClampedStart),
                          }}
                        >
                          {group.isExtendedOpen && (
                            <span className="px-1.5 text-[10px] font-medium text-amber-200 dark:text-amber-900 truncate">
                              {t("calendar.markets_extended")}
                            </span>
                          )}
                        </div>
                      )}
                      {visible && (
                        <div
                          className={`absolute top-0.5 h-6 rounded ${color} flex items-center overflow-hidden transition-all`}
                          style={{
                            left: pct(clampedStart),
                            width: pct(clampedEnd - clampedStart),
                          }}
                        >
                          <span className="px-1.5 text-[10px] font-semibold text-white/90 truncate">
                            {group.isOpen
                              ? t("calendar.markets_open")
                              : opensInLabel
                              ? `+${opensInLabel}`
                              : null}
                          </span>
                        </div>
                      )}
                      {/* If market continues beyond the 24h window, show an arrow hint */}
                      {(group.endRel > WINDOW_MINUTES || (group.extEndRel !== null && group.extEndRel > WINDOW_MINUTES)) && (
                        <div className="absolute right-0 top-0 flex h-7 items-center pr-1 text-[10px] text-slate-400">→</div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Group detail modal */}
      {selectedGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setSelectedGroup(null)}
        >
          <div
            className="w-full max-w-2xl rounded-lg border border-slate-700 bg-slate-900 p-5 shadow-2xl dark:border-slate-300 dark:bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3 dark:border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-100 dark:text-slate-900">
                  {selectedGroup.items.length > 1
                    ? t("calendar.markets_group_modal_title", { count: selectedGroup.items.length })
                    : selectedGroup.items[0].exchange.name}
                </h3>
                <p className="text-xs text-slate-400 dark:text-slate-600">
                  {t("calendar.markets_group_modal_subtitle")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGroup(null)}
                aria-label={t("common.close")}
                className="rounded px-2 py-1 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-200 dark:hover:bg-slate-100 dark:hover:text-slate-900"
              >
                ✕
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-left text-slate-400 dark:border-slate-200 dark:text-slate-600">
                    <th className="py-2 pr-3">{t("brokers.exchange_name")}</th>
                    <th className="py-2 pr-3">MIC / {t("brokers.exchange_country")}</th>
                    <th className="py-2 pr-3">{t("calendar.markets_core_hours")}</th>
                    <th className="py-2 pr-3">{t("calendar.markets_extended_hours")}</th>
                    <th className="py-2">{t("calendar.markets_status_col")}</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedGroup.items.map((item) => {
                    const ex = item.exchange;
                    const statusLabel = item.isTodayClosed
                      ? t("calendar.markets_holiday")
                      : item.isOpen
                      ? t("calendar.markets_open")
                      : item.isExtendedOpen
                      ? t("calendar.markets_extended")
                      : t("calendar.markets_closed");
                    const statusCls = item.isTodayClosed
                      ? "bg-rose-900/50 text-rose-300 dark:bg-rose-100 dark:text-rose-800"
                      : item.isOpen
                      ? "bg-teal-500/20 text-teal-300 dark:bg-teal-100 dark:text-teal-800"
                      : item.isExtendedOpen
                      ? "bg-amber-500/20 text-amber-300 dark:bg-amber-100 dark:text-amber-800"
                      : "bg-slate-800 text-slate-400 dark:bg-slate-200 dark:text-slate-700";

                    return (
                      <tr key={ex.id} className="border-b border-slate-800/60 dark:border-slate-200/70">
                        <td className="py-2 pr-3 font-medium text-slate-200 dark:text-slate-900">
                          {ex.name}
                          {ex.suffix && (
                            <span className="ml-1 text-[10px] text-slate-500">.{ex.suffix}</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-slate-400 dark:text-slate-600">
                          {[ex.mic, ex.country, ex.currency].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="py-2 pr-3 text-slate-300 dark:text-slate-800">
                          {ex.open_time} – {ex.close_time}
                          <div className="text-[10px] text-slate-500">{ex.timezone || FALLBACK_TZ}</div>
                        </td>
                        <td className="py-2 pr-3 text-amber-300/90 dark:text-amber-700">
                          {ex.extended_open_time && ex.extended_close_time
                            ? `${ex.extended_open_time} – ${ex.extended_close_time}`
                            : "—"}
                        </td>
                        <td className="py-2">
                          <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${statusCls}`}>
                            {statusLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
