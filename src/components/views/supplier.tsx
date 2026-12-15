"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Boxes, CircleCheck, CircleX, ExternalLink, Expand, FileSpreadsheet, GitCompareArrows, Shrink, StickyNote, Workflow } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Model } from "@/lib/client/data";
import { useUrlFilter } from "@/lib/client/url-state";
import { computeForLabel, pct } from "@/lib/domain/metrics";
import { isFilterActive, matchesFilter } from "@/lib/domain/filters";
import { isSupportPositive, NDC_LABEL } from "@/lib/domain/status";
import { DataGate } from "@/components/shell/data-gate";
import { RichText } from "@/components/shell/inspector";
import { FilterBar } from "@/components/explorer/filter-bar";
import { FeatureList } from "@/components/explorer/feature-list";
import { areaKey, SupplierTree, supplierKey, useTreeExpansion } from "@/components/explorer/supplier-tree";
import { CoverageRing, DistributionBar, NDC_COLOR, ndcSegments, supportSegments } from "@/components/status/status";
import { Button, Card, CardHeader, DerivedTag, EmptyState, PageHeader, Segmented, Tip } from "@/components/ui/primitives";
import { supplierHref } from "@/lib/runtime";
import { cn } from "@/lib/utils";

function Stat({ label, value, color, href }: { label: string; value: ReactNode; color?: string; href?: string }) {
  const inner = (
    <div className="rounded-xl border border-border bg-surface-2/50 px-3 py-2.5 transition-colors hover:bg-surface-2">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        {color && <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />}
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-text">{value}</div>
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

type ListTab = "gaps" | "verify" | "unsupported" | "unknown";

function SupplierContent({ model, id }: { model: Model; id: string }) {
  const supplier = model.supplierById.get(id);
  const params = useSearchParams();
  const focusArea = params.get("area");
  const [filter] = useUrlFilter();
  const all = useMemo(() => model.featuresBySupplier.get(id) ?? [], [model, id]);
  const features = useMemo(() => all.filter((f) => matchesFilter(f, { ...filter, suppliers: [] })), [all, filter]);
  const active = isFilterActive({ ...filter, suppliers: [] });
  const initial = supplier ? [supplierKey(id), ...(focusArea ? [areaKey(id, focusArea)] : supplier.areas.map((a) => areaKey(id, a)))] : [];
  const exp = useTreeExpansion(active, initial);
  const [tab, setTab] = useState<ListTab>("gaps");

  useEffect(() => {
    if (!focusArea) return;
    const el = document.getElementById(`area-${id}-${focusArea.replace(/\W+/g, "-")}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusArea, id]);

  const supplierName = supplier?.name;
  useEffect(() => {
    if (supplierName) document.title = `${supplierName} · NDC Coverage Explorer`;
  }, [supplierName]);

  if (!supplier) {
    return (
      <Card className="mx-auto mt-10 max-w-xl">
        <EmptyState icon={<Boxes className="size-6" />} title="Supplier not found">
          No worksheet matches “{id}”. It may have been renamed or removed in the workbook.{" "}
          <Link href="/explorer" className="text-primary underline">
            Browse suppliers
          </Link>
        </EmptyState>
      </Card>
    );
  }
  const s = model.summaryBySupplier.get(id)!;
  const ndcKinds = (["implemented", "partial", "not_implemented", "unsupported", "unknown"] as const).filter((k) => k !== "unsupported" || s.ndc.unsupported > 0);
  const lists: Record<ListTab, { label: string; items: typeof all; derived?: boolean; empty: string }> = {
    gaps: {
      label: "Supported, not fully implemented",
      items: all.filter((f) => isSupportPositive(f.support.kind) && (f.ndc.kind === "not_implemented" || f.ndc.kind === "partial")),
      derived: true,
      empty: "No supported-but-not-fully-implemented features.",
    },
    verify: { label: "Needs verification", items: all.filter((f) => f.review.kind === "needs_verification"), empty: "Nothing flagged for verification." },
    unsupported: { label: "Unsupported", items: all.filter((f) => f.support.kind === "unsupported"), empty: "No features are marked unsupported by the supplier." },
    unknown: {
      label: "Unknown",
      items: all.filter((f) => f.ndc.kind === "unknown" || f.support.kind === "unknown"),
      empty: "No unknown statuses.",
    },
  };
  const allKeys = [supplierKey(id), ...supplier.areas.map((a) => areaKey(id, a))];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Supplier"
        title={supplier.name}
        description={`${s.checks} feature checks across ${supplier.areas.length} categories · worksheet “${supplier.sheetTitle}”`}
        actions={
          <>
            <a href={supplier.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm shadow-card hover:bg-surface-2">
              Worksheet <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <Link href={`/compare?s=${id}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm shadow-card hover:bg-surface-2">
              <GitCompareArrows className="size-4" aria-hidden /> Compare
            </Link>
            <Link href={`/export?s=${encodeURIComponent(id)}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm shadow-card hover:bg-surface-2">
              <FileSpreadsheet className="size-4" aria-hidden /> Excel
            </Link>
            <Link href={`/graph?focus=${id}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-fg shadow-card hover:opacity-90">
              <Workflow className="size-4" aria-hidden /> Graph
            </Link>
          </>
        }
      />

      {supplier.notes.map((n) => (
        <div key={n.cell} className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--c-partial)_40%,transparent)] bg-[var(--s-partial)] p-3 text-sm">
          <StickyNote className="mt-0.5 size-4 shrink-0 text-[var(--c-partial)]" aria-hidden />
          <div>
            <RichText text={n.text} />
            <p className="mt-0.5 text-[11px] text-muted">Supplier note · cell {n.cell}</p>
          </div>
        </div>
      ))}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-5">
            <CoverageRing value={s.coverage} size={92} stroke={9} label="Implemented" />
            <div className={cn("grid flex-1 grid-cols-2 gap-2", ndcKinds.length > 4 ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
              {ndcKinds.map((k) => (
                <Stat key={k} label={NDC_LABEL[k]} value={s.ndc[k]} color={NDC_COLOR[k]} href={supplierHref(id, `ndc=${k}`)} />
              ))}
            </div>
          </div>
          <div className="mt-5 space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs text-muted">
                <span>NDC implementation</span>
                <span>
                  {pct(s.coverage)} implemented · {pct(s.coverageInclPartial)} incl. partial
                </span>
              </div>
              <DistributionBar segments={ndcSegments(s.ndc)} height={10} />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-muted">
                <span>Supplier capability</span>
                <span>
                  {s.support.supported} supported · {s.support.inferred} inferred · {s.support.unsupported} unsupported · {s.support.unknown} unknown
                </span>
              </div>
              <DistributionBar segments={supportSegments(s.support)} height={10} />
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Worksheet statistics" description="As written on the supplier tab, checked against its rows" />
          <ul className="divide-y divide-border px-5 pb-4">
            {supplier.reportedStats.map((st) => {
              const computed = computeForLabel(st.label, all);
              const ok = computed !== null && st.numeric !== null ? computed === st.numeric : null;
              return (
                <li key={st.cell} className="flex items-center gap-2 py-2 text-sm">
                  <span className="flex-1 text-muted">{st.label}</span>
                  <span className="font-semibold tabular-nums text-text">{st.value}</span>
                  {ok !== null && (
                    <Tip content={ok ? `Matches ${computed} rows` : `Rows give ${computed}`}>
                      {ok ? <CircleCheck className="size-4 text-[var(--c-implemented)]" aria-label="Reconciled" /> : <CircleX className="size-4 text-[var(--c-not-implemented)]" aria-label="Mismatch" />}
                    </Tip>
                  )}
                </li>
              );
            })}
            <li className="flex items-center gap-2 py-2 text-sm">
              <span className="flex-1 text-muted">Needs verification</span>
              <span className="font-semibold tabular-nums text-text">{s.needsVerification}</span>
            </li>
            {supplier.reportedStats.length === 0 && <li className="py-2 text-sm text-muted">No statistics block on this tab.</li>}
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Attention list"
          description="Capabilities that need follow-up"
          actions={
            <Segmented
              label="List"
              value={tab}
              onChange={setTab}
              options={(Object.keys(lists) as ListTab[]).map((k) => ({ value: k, label: `${lists[k].label} (${lists[k].items.length})` }))}
            />
          }
        />
        <div className="px-5 pb-4">
          {lists[tab].derived && (
            <p className="mb-2 flex items-center gap-2 text-xs text-muted">
              <DerivedTag /> Supplier support Supported or Inferred while NDC is Partial or Not implemented.
            </p>
          )}
          <div className="max-h-96 overflow-y-auto">
            <FeatureList features={lists[tab].items} empty={lists[tab].empty} />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Feature categories"
          description="Expandable categories with every feature, status, detail and note from the worksheet"
          actions={
            <>
              <Button size="sm" variant="outline" onClick={() => exp.expandAll(allKeys)}>
                <Expand className="size-3.5" /> Expand all
              </Button>
              <Button size="sm" variant="ghost" onClick={() => exp.collapseAll(allKeys)}>
                <Shrink className="size-3.5" /> Collapse
              </Button>
            </>
          }
        />
        <div className="px-5 pb-2">
          <FilterBar model={model} scope={all} placeholder={`Search ${supplier.name} features…`} />
          <p className="mt-2 text-xs text-muted">
            {features.length} of {all.length} features
          </p>
        </div>
        <div className="px-3 pb-4 sm:px-4">
          {features.length ? (
            <SupplierTree model={model} suppliers={[supplier]} features={features} exp={exp} showRoot={false} />
          ) : (
            <EmptyState title="No features match these filters" />
          )}
        </div>
      </Card>
    </div>
  );
}

export function SupplierView() {
  const params = useParams<{ slug?: string }>();
  const search = useSearchParams();
  // Server mode: /suppliers/<id>. Static export (GitHub Pages): /supplier/?id=<id>.
  const id = params.slug ? decodeURIComponent(params.slug) : (search.get("id") ?? "");
  return <DataGate>{(model) => <SupplierContent key={id} model={model} id={id} />}</DataGate>;
}
