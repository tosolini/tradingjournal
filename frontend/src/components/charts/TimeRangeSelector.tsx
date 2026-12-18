import { useTranslation } from "react-i18next";

export type TimeRangeKey = "1M" | "3M" | "6M" | "1Y" | "ALL";

const RANGE_MONTHS: Record<Exclude<TimeRangeKey, "ALL">, number> = {
  "1M": 1,
  "3M": 3,
  "6M": 6,
  "1Y": 12,
};

/**
 * Filter time-series points by a trailing month range relative to the latest point date.
 */
export function filterPointsByRange<T extends { date: string }>(points: T[], range: TimeRangeKey): T[] {
  if (!points.length || range === "ALL") return points;
  const months = RANGE_MONTHS[range];
  const lastDateStr = points[points.length - 1].date;
  const d = lastDateStr ? new Date(`${lastDateStr}T00:00:00`) : new Date();
  const originalDay = d.getDate();
  d.setMonth(d.getMonth() - months);
  if (d.getDate() !== originalDay) {
    d.setDate(0);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const from = `${yyyy}-${mm}-${dd}`;
  return points.filter((p) => p.date >= from);
}

interface TimeRangeSelectorProps {
  range: TimeRangeKey;
  onChange: (next: TimeRangeKey) => void;
  showLabels?: boolean;
  onToggleLabels?: () => void;
}

/**
 * Shared 1M / 3M / 6M / 1Y / All timeframe selector with optional Labels toggle.
 */
export function TimeRangeSelector({
  range,
  onChange,
  showLabels,
  onToggleLabels,
}: TimeRangeSelectorProps) {
  const { t } = useTranslation();

  const ranges: { key: TimeRangeKey; label: string }[] = [
    { key: "1M", label: t("dashboard.range_1m") },
    { key: "3M", label: t("dashboard.range_3m") },
    { key: "6M", label: t("dashboard.range_6m") },
    { key: "1Y", label: t("dashboard.range_1y") },
    { key: "ALL", label: t("dashboard.range_all") },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        className="flex rounded-lg border border-slate-600/50 p-0.5 text-xs dark:border-slate-300/60"
        role="group"
        aria-label={t("dashboard.range_aria")}
      >
        {ranges.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => onChange(r.key)}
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

      {onToggleLabels !== undefined && showLabels !== undefined && (
        <button
          type="button"
          onClick={onToggleLabels}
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
      )}
    </div>
  );
}
