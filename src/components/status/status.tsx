"use client";

import { CircleCheck, CircleDashed, CircleHelp, CircleX, Sparkles } from "lucide-react";
import type { Feature, NdcKind, ReviewKind, SupportKind } from "@/lib/domain/schema";
import { NDC_LABEL, NDC_ORDER, SUPPORT_LABEL, SUPPORT_ORDER } from "@/lib/domain/status";
import type { Counts } from "@/lib/domain/metrics";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/primitives";

export const NDC_COLOR: Record<NdcKind, string> = {
  implemented: "var(--c-implemented)",
  partial: "var(--c-partial)",
  not_implemented: "var(--c-not-implemented)",
  unsupported: "var(--c-ndc-unsupported)",
  unknown: "var(--c-unknown)",
  unspecified: "var(--c-unspecified)",
  other: "var(--c-other)",
};
const NDC_SOFT: Record<NdcKind, string> = {
  implemented: "var(--s-implemented)",
  partial: "var(--s-partial)",
  not_implemented: "var(--s-not-implemented)",
  unsupported: "var(--s-ndc-unsupported)",
  unknown: "var(--s-unknown)",
  unspecified: "var(--s-unspecified)",
  other: "var(--s-other)",
};
export const SUPPORT_COLOR: Record<SupportKind, string> = {
  supported: "var(--c-supported)",
  inferred: "var(--c-inferred)",
  unsupported: "var(--c-unsupported)",
  unknown: "var(--c-unknown)",
  unspecified: "var(--c-unspecified)",
  other: "var(--c-other)",
};
const SUPPORT_SOFT: Record<SupportKind, string> = {
  supported: "var(--s-supported)",
  inferred: "var(--s-inferred)",
  unsupported: "var(--s-unsupported)",
  unknown: "var(--s-unknown)",
  unspecified: "var(--s-unspecified)",
  other: "var(--s-other)",
};
export const REVIEW_COLOR: Record<ReviewKind, string> = {
  none: "var(--c-unknown)",
  gap: "var(--c-gap)",
  needs_verification: "var(--c-verify)",
  limited_coverage: "var(--c-limited)",
  discrepancy: "var(--c-discrepancy)",
  legacy: "var(--c-legacy)",
  different_limits: "var(--c-limits)",
  other: "var(--c-other)",
};

/** Text colours (AA contrast on surfaces and soft chips). Fill colours above are for bars, dots and charts. */
export const NDC_TEXT: Record<NdcKind, string> = {
  implemented: "var(--t-implemented)",
  partial: "var(--t-partial)",
  not_implemented: "var(--t-not-implemented)",
  unsupported: "var(--t-ndc-unsupported)",
  unknown: "var(--muted)",
  unspecified: "var(--muted)",
  other: "var(--t-other)",
};
export const SUPPORT_TEXT: Record<SupportKind, string> = {
  supported: "var(--t-supported)",
  inferred: "var(--t-inferred)",
  unsupported: "var(--t-unsupported)",
  unknown: "var(--muted)",
  unspecified: "var(--muted)",
  other: "var(--t-other)",
};
export const REVIEW_TEXT: Record<ReviewKind, string> = {
  none: "var(--muted)",
  gap: "var(--t-gap)",
  needs_verification: "var(--t-verify)",
  limited_coverage: "var(--t-limited)",
  discrepancy: "var(--t-discrepancy)",
  legacy: "var(--t-legacy)",
  different_limits: "var(--t-limits)",
  other: "var(--t-other)",
};

const SUPPORT_ICON: Record<SupportKind, typeof CircleCheck> = {
  supported: CircleCheck,
  inferred: Sparkles,
  unsupported: CircleX,
  unknown: CircleHelp,
  unspecified: CircleDashed,
  other: CircleHelp,
};

export const NDC_HELP: Partial<Record<NdcKind, string>> = {
  unspecified: "The NDC status cell is empty in the workbook.",
  other: "Value not in the known vocabulary; shown exactly as written in the workbook.",
};
export const SUPPORT_HELP: Partial<Record<SupportKind, string>> = {
  inferred: "Supplier support is inferred, not explicitly confirmed.",
  unspecified: "The supplier support cell is empty in the workbook.",
  other: "Value not in the known vocabulary; shown exactly as written in the workbook.",
};

/** NDC implementation status: filled chip with dot. */
export function NdcChip({ kind, raw, size = "md", className }: { kind: NdcKind; raw?: string; size?: "sm" | "md"; className?: string }) {
  const label = raw || NDC_LABEL[kind];
  return (
    <Tip content={NDC_HELP[kind] ? `NDC: ${NDC_HELP[kind]}` : undefined}>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium whitespace-nowrap",
          size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs",
          kind === "unspecified" && "border border-dashed border-border-strong",
          className,
        )}
        style={{ background: NDC_SOFT[kind], color: NDC_TEXT[kind] }}
      >
        <span className="size-1.5 rounded-full" style={{ background: NDC_COLOR[kind] }} aria-hidden />
        <span className="sr-only">NDC status: </span>
        {label}
      </span>
    </Tip>
  );
}

/** Supplier support: outlined chip with icon (deliberately different shape from NDC chips). */
export function SupportChip({ kind, raw, size = "md", className }: { kind: SupportKind; raw?: string; size?: "sm" | "md"; className?: string }) {
  const Icon = SUPPORT_ICON[kind];
  const label = raw || SUPPORT_LABEL[kind];
  return (
    <Tip content={SUPPORT_HELP[kind] ? `Supplier: ${SUPPORT_HELP[kind]}` : undefined}>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-md border font-medium whitespace-nowrap",
          size === "sm" ? "px-1.5 py-px text-[11px]" : "px-2 py-0.5 text-xs",
          kind === "inferred" || kind === "unspecified" ? "border-dashed" : "border-solid",
          className,
        )}
        style={{
          color: SUPPORT_TEXT[kind],
          borderColor: `color-mix(in srgb, ${SUPPORT_COLOR[kind]} 45%, transparent)`,
          background: SUPPORT_SOFT[kind],
        }}
      >
        <Icon className={size === "sm" ? "size-3" : "size-3.5"} aria-hidden />
        <span className="sr-only">Supplier support: </span>
        {label}
      </span>
    </Tip>
  );
}

export function ReviewBadge({ kind, raw, className }: { kind: ReviewKind; raw: string; className?: string }) {
  if (!raw) return null;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-px text-[11px] font-semibold whitespace-nowrap", className)}
      style={{ color: REVIEW_TEXT[kind], background: `color-mix(in srgb, ${REVIEW_COLOR[kind]} 12%, transparent)` }}
    >
      <span className="sr-only">Review: </span>
      {raw}
    </span>
  );
}

export function FeatureStatus({ f, size = "md" }: { f: Feature; size?: "sm" | "md" }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <SupportChip kind={f.support.kind} raw={f.support.raw} size={size} />
      <NdcChip kind={f.ndc.kind} raw={f.ndc.raw} size={size} />
      <ReviewBadge kind={f.review.kind} raw={f.review.raw} />
    </span>
  );
}

/** Stacked horizontal bar of a distribution, with accessible text. */
export function DistributionBar({
  segments,
  className,
  height = 8,
  onSegmentClick,
}: {
  segments: { key: string; label: string; value: number; color: string }[];
  className?: string;
  height?: number;
  onSegmentClick?: (key: string) => void;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const summary = segments.filter((s) => s.value).map((s) => `${s.label} ${s.value}`).join(", ");
  return (
    <div className={cn("flex w-full overflow-hidden rounded-full bg-surface-3", className)} style={{ height }} role="img" aria-label={summary || "No data"}>
      {total > 0 &&
        segments.map((s) =>
          s.value ? (
            <Tip key={s.key} content={`${s.label}: ${s.value} (${Math.round((s.value / total) * 100)}%)`}>
              <span
                onClick={onSegmentClick ? () => onSegmentClick(s.key) : undefined}
                className={cn("h-full transition-opacity hover:opacity-80", onSegmentClick && "cursor-pointer")}
                style={{ width: `${(s.value / total) * 100}%`, background: s.color }}
              />
            </Tip>
          ) : null,
        )}
    </div>
  );
}

export function ndcSegments(counts: Counts<NdcKind>) {
  return NDC_ORDER.filter((k) => counts[k] > 0 || (k !== "other" && k !== "unspecified")).map((k) => ({
    key: k,
    label: NDC_LABEL[k],
    value: counts[k],
    color: NDC_COLOR[k],
  }));
}
export function supportSegments(counts: Counts<SupportKind>) {
  return SUPPORT_ORDER.filter((k) => counts[k] > 0 || (k !== "other" && k !== "unspecified")).map((k) => ({
    key: k,
    label: SUPPORT_LABEL[k],
    value: counts[k],
    color: SUPPORT_COLOR[k],
  }));
}

export function CoverageRing({ value, size = 56, stroke = 6, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${label ?? "Coverage"} ${Math.round(value * 100)}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          visibility={value > 0 ? "visible" : "hidden"}
          stroke="var(--c-implemented)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * value} ${c}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <span className="absolute text-[11px] font-semibold tabular-nums text-text">{Math.round(value * 100)}%</span>
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-xs text-muted">
          <span className={cn("size-2.5 rounded-sm", i.dashed && "border border-dashed border-border-strong")} style={{ background: i.dashed ? "transparent" : i.color }} aria-hidden />
          {i.label}
        </span>
      ))}
    </div>
  );
}
