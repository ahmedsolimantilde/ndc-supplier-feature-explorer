"use client";

import Link from "next/link";
import { BookOpen, CircleCheck, CircleX, ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import type { Model } from "@/lib/client/data";
import { computeForLabel, pct } from "@/lib/domain/metrics";
import { NDC_LABEL } from "@/lib/domain/status";
import { DataGate } from "@/components/shell/data-gate";
import { AreaCoverage, CoverageHeatmap, GapsBySupplier, NdcDonut, SupplierStackedBars, SupportedVsImplemented } from "@/components/charts/charts";
import { DistributionBar, NDC_COLOR, supportSegments } from "@/components/status/status";
import { Card, CardHeader, DerivedTag, OfficialTag, PageHeader, Tip } from "@/components/ui/primitives";
import { cn, formatNumber } from "@/lib/utils";

function Kpi({ label, value, hint, tag, accent, href, footer }: { label: string; value: ReactNode; hint?: ReactNode; tag?: ReactNode; accent?: string; href?: string; footer?: ReactNode }) {
  const body = (
    <Card className="group relative h-full overflow-hidden p-4 transition-shadow hover:shadow-pop">
      {accent && <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: accent }} aria-hidden />}
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <span className="text-xs font-medium text-muted">{label}</span>
        {tag}
      </div>
      <div className="mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-text">{value}</div>
      {hint && <div className="mt-2 text-xs text-muted">{hint}</div>}
      {footer && <div className="mt-3">{footer}</div>}
    </Card>
  );
  return href ? (
    <Link href={href} className="block h-full rounded-2xl">
      {body}
    </Link>
  ) : (
    body
  );
}

function ReconMark({ ok, computed }: { ok: boolean | null; computed: number | null }) {
  if (ok === null) return null;
  return (
    <Tip content={ok ? "Matches the value recomputed from all supplier rows." : `Recomputed value is ${computed} – see Data Synchronization.`}>
      {ok ? <CircleCheck className="size-3.5 text-[var(--c-implemented)]" aria-label="Reconciled" /> : <CircleX className="size-3.5 text-[var(--c-not-implemented)]" aria-label="Mismatch" />}
    </Tip>
  );
}

function OverviewContent({ model }: { model: Model }) {
  const { summary: s, ds } = model;
  const ov = ds.overview;
  /** Unsupported is a newer NDC status: shown only when the workbook uses it. */
  const ndcKpis = (["implemented", "partial", "not_implemented", "unsupported", "unknown"] as const).filter((k) => k !== "unsupported" || s.ndc.unsupported > 0);
  const kpiHref = (label: string) => {
    const l = label.toLowerCase();
    if (l.includes("supplier")) return "/explorer";
    if (l.includes("gap")) return "/gaps";
    if (l.includes("verification")) return "/gaps?tab=verify";
    if (l.includes("implemented")) return "/explorer?ndc=implemented";
    return "/features";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="NDC Integration Platform"
        title={ov?.title ?? ds.spreadsheetTitle ?? "NDC supplier coverage"}
        description={
          <>
            {ov?.subtitle.join(" ")}{" "}
            <span className="text-subtle">
              Source: <a href={ds.spreadsheetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-text">
                {ds.spreadsheetTitle ?? "Google Sheet"} <ExternalLink className="size-3" aria-hidden />
              </a>
            </span>
          </>
        }
      />

      {/* Official workbook KPIs (read from the Overview tab, reconciled) */}
      <section aria-label="Workbook totals" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {(ov?.kpis.length ? ov.kpis : []).map((k) => {
          const computed = computeForLabel(k.label, ds.features, ds.suppliers.length);
          return (
            <Kpi
              key={k.cell}
              label={k.label}
              value={k.value}
              href={kpiHref(k.label)}
              tag={
                <span className="flex items-center gap-1">
                  <ReconMark ok={computed === null || k.numeric === null ? null : computed === k.numeric} computed={computed} />
                  <OfficialTag />
                </span>
              }
              hint={`Overview!${k.cell}`}
            />
          );
        })}
        {!ov && (
          <>
            <Kpi label="Suppliers" value={ds.suppliers.length} tag={<DerivedTag />} />
            <Kpi label="Checks" value={formatNumber(s.checks)} tag={<DerivedTag />} />
            <Kpi label="Implemented" value={formatNumber(s.ndc.implemented)} tag={<DerivedTag />} />
          </>
        )}
      </section>

      {/* Status breakdown KPIs */}
      <section
        aria-label="Status breakdown"
        className={cn("grid grid-cols-2 gap-3 md:grid-cols-4", ndcKpis.length > 4 ? "2xl:grid-cols-9" : "2xl:grid-cols-8")}
      >
        {ndcKpis.map((k) => (
          <Kpi
            key={k}
            label={NDC_LABEL[k]}
            value={formatNumber(s.ndc[k])}
            accent={NDC_COLOR[k]}
            hint={`${pct(s.checks ? s.ndc[k] / s.checks : 0)} of checks`}
            href={`/explorer?ndc=${k}`}
          />
        ))}
        <Kpi label="Supplier-supported" value={formatNumber(s.support.supported + s.support.inferred)} accent="var(--c-supported)" hint={`${s.support.supported} confirmed · ${s.support.inferred} inferred`} href="/explorer?support=supported|inferred" />
        <Kpi label="Supplier-unsupported" value={formatNumber(s.support.unsupported)} accent="var(--c-unsupported)" hint={`${s.support.unknown} unknown`} href="/explorer?support=unsupported" />
        <Kpi
          label="Supported, not fully implemented"
          value={formatNumber(s.supportedNotFull)}
          accent="var(--c-partial)"
          tag={<DerivedTag />}
          hint="Supported/inferred · Partial or Not impl."
          href="/gaps?tab=derived"
        />
        <Kpi label="Overall coverage" value={pct(s.coverage)} accent="var(--c-implemented)" tag={<DerivedTag />} hint={`${pct(s.coverageInclPartial)} incl. partial`} />
      </section>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader title="Overall implementation distribution" description="NDC status across all supplier feature checks. Click to drill down." />
          <div className="px-5 pb-5">
            <NdcDonut model={model} />
            <div className="mt-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Supplier capability distribution</span>
                <span>{formatNumber(s.checks)} checks</span>
              </div>
              <DistributionBar segments={supportSegments(s.support)} height={10} />
            </div>
          </div>
        </Card>
        <Card className="xl:col-span-3">
          <CardHeader title="Feature coverage by category" description="NDC status share per functional area, across all suppliers." />
          <div className="px-5 pb-5">
            <AreaCoverage model={model} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Supplier coverage" description="Per supplier – switch between NDC implementation and supplier capability. Click a bar to open the supplier." />
          <div className="px-5 pb-5">
            <SupplierStackedBars model={model} />
          </div>
        </Card>
        <div className="grid gap-4">
          <Card>
            <CardHeader title="Implementation gaps by supplier" description="Top suppliers with supported-but-not-implemented features and open verifications." actions={<DerivedTag />} />
            <div className="px-5 pb-4">
              <GapsBySupplier model={model} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Supported vs implemented" description="Each dot is a supplier; size = supported but not fully implemented." actions={<DerivedTag />} />
            <div className="px-3 pb-3">
              <SupportedVsImplemented model={model} />
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader title="Supplier × category heatmap" description="Share of feature checks per supplier and area. Click a cell to open that supplier’s area." />
        <div className="px-5 pb-5">
          <CoverageHeatmap model={model} />
        </div>
      </Card>

      {ov && ov.definitions.length > 0 && (
        <Card>
          <CardHeader icon={<BookOpen className="size-4 text-primary" />} title="Definitions" description={`From the ${ov.sheetTitle} worksheet`} />
          <dl className="grid gap-3 px-5 pb-5 md:grid-cols-3">
            {ov.definitions.map((d) => (
              <div key={d.term} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <dt className="text-sm font-semibold text-text">{d.term}</dt>
                <dd className="mt-1 text-sm text-muted">{d.definition}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
    </div>
  );
}

export function OverviewView() {
  return <DataGate>{(model) => <OverviewContent model={model} />}</DataGate>;
}
