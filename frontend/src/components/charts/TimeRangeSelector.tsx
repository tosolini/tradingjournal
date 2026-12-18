import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { backfillPortfolioSnapshots } from "../../lib/api";
import { useToast } from "../../contexts/ToastContext";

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
  showBackfill?: boolean;
}

/**
 * Shared 1M / 3M / 6M / 1Y / All timeframe selector with optional Labels toggle and Backfill action.
 */
export function TimeRangeSelector({
  range,
  onChange,
  showLabels,
  onToggleLabels,
  showBackfill = false,
}: TimeRangeSelectorProps) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();

  const backfillMutation = useMutation({
    mutationFn: () => backfillPortfolioSnapshots(90),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["daily-pnl"] });
      qc.invalidateQueries({ queryKey: ["portfolio-history"] });
      qc.invalidateQueries({ queryKey: ["dashboard-kpis"] });
      qc.invalidateQueries({ queryKey: ["portfolio-snapshots"] });
      if (res.created > 0 || res.updated > 0) {
        toast.success(t("charts.backfill_success", { count: res.created + res.updated }));
      } else {
        toast.info(t("charts.backfill_none"));
      }
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : t("charts.backfill_error");
      toast.error(msg);
    },
  });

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

      {showBackfill && (
        <button
          type="button"
          disabled={backfillMutation.isPending}
          onClick={() => backfillMutation.mutate()}
          title={t("charts.backfill_tooltip")}
          className="rounded-lg border border-slate-600/50 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-teal-500/40 hover:bg-teal-500/10 hover:text-teal-300 disabled:opacity-50 dark:border-slate-300/60 dark:text-slate-600 dark:hover:text-teal-800"
        >
          {backfillMutation.isPending ? t("charts.backfill_loading") : t("charts.backfill_btn")}
        </button>
      )}
    </div>
  );
}
