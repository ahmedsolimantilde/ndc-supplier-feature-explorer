"use client";

import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import type { Model } from "@/lib/client/data";
import { useInspector, useUrlFilter } from "@/lib/client/url-state";
import { summarize, type FeatureRowKey, type Summary } from "@/lib/domain/metrics";
import type { Feature } from "@/lib/domain/schema";
import { matchesQuery } from "@/lib/domain/filters";
import { DataGate } from "@/components/shell/data-gate";
import { DistributionBar, NdcChip, ndcSegments, supportSegments, SupportChip, ReviewBadge } from "@/components/status/status";
import { Card, EmptyState, MultiSelect, PageHeader, SearchInput, Segmented, Tip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type Sort = "sheet" | "coverage_asc" | "coverage_desc" | "gaps";

function FeatureRow({ row, list, sum, open, onToggle }: { row: FeatureRowKey; list: Feature[]; sum: Summary; open: boolean; onToggle: () => void }) {
  const { open: inspect } = useInspector();
  return (
    <li className="border-b border-border last:border-0">
      <button onClick={onToggle} aria-expanded={open} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-left hover:bg-surface-2 md:grid-cols-[minmax(200px,1.2fr)_2fr_repeat(3,72px)]">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRight className={cn("size-4 shrink-0 text-subtle transition-transform", open && "rotate-90")} aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-text">{row.name}</span>
            <span className="block truncate text-xs text-muted">{row.area}</span>
          </span>
        </span>
        <span className="col-span-2 space-y-1 md:col-span-1">
          <DistributionBar segments={ndcSegments(sum.ndc)} height={8} />
          <DistributionBar segments={supportSegments(sum.support)} height={4} />
        </span>
        <span className="hidden text-right text-sm tabular-nums text-text md:block">
          {sum.ndc.implemented}
          <span className="text-subtle">/{sum.checks}</span>
        </span>
        <span className="hidden text-right text-sm tabular-nums text-text md:block">{sum.support.supported + sum.support.inferred}</span>
        <span className={cn("hidden text-right text-sm tabular-nums md:block", sum.supportedNotFull ? "font-semibold text-[var(--t-partial)]" : "text-subtle")}>{sum.supportedNotFull}</span>
      </button>
      {open && (
        <div className="grid animate-fade-in gap-2 bg-surface-2/50 px-4 pb-4 pt-1 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((f) => (
            <button key={f.id} onClick={() => inspect(f.id)} className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface p-2.5 text-left hover:shadow-pop">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-text">{f.supplierName}</span>
                <ReviewBadge kind={f.review.kind} raw={f.review.raw} />
              </span>
              <span className="flex flex-wrap gap-1.5">
                <SupportChip kind={f.support.kind} raw={f.support.raw} size="sm" />
                <NdcChip kind={f.ndc.kind} raw={f.ndc.raw} size="sm" />
              </span>
              {f.details && <span className="line-clamp-2 text-xs text-muted">{f.details}</span>}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

function FeaturesContent({ model }: { model: Model }) {
  const [filter, update] = useUrlFilter();
  const [sort, setSort] = useState<Sort>("sheet");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const rows = useMemo(() => {
    const out = model.rows
      .filter((r) => !filter.areas.length || filter.areas.includes(r.area))
      .map((r) => {
        const list = [...(model.matrix.get(r.key)?.values() ?? [])];
        return { row: r, list, sum: summarize(list) };
      })
      .filter((x) => !filter.q || x.list.some((f) => matchesQuery(f, filter.q)));
    if (sort === "coverage_asc") out.sort((a, b) => a.sum.coverage - b.sum.coverage);
    if (sort === "coverage_desc") out.sort((a, b) => b.sum.coverage - a.sum.coverage);
    if (sort === "gaps") out.sort((a, b) => b.sum.supportedNotFull - a.sum.supportedNotFull);
    return out;
  }, [model, filter, sort]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Feature Coverage"
        title="Every feature across every supplier"
        description="Each row aggregates one feature over all supplier worksheets. The thick bar is NDC implementation, the thin bar is supplier capability. Expand a row to see each supplier."
      />
      <Card className="flex flex-wrap items-center gap-2 p-4">
        <SearchInput value={filter.q} onChange={(q) => update({ q })} placeholder="Search features, details…" className="w-full sm:w-72" />
        <MultiSelect label="Area" value={filter.areas} onChange={(areas) => update({ areas })} options={model.areas.map((a) => ({ value: a, label: a }))} />
        <div className="flex-1" />
        <Segmented
          label="Sort"
          value={sort}
          onChange={setSort}
          options={[
            { value: "sheet", label: "Workbook order" },
            { value: "coverage_asc", label: "Least implemented" },
            { value: "coverage_desc", label: "Most implemented" },
            { value: "gaps", label: "Most gaps" },
          ]}
        />
      </Card>
      <Card className="overflow-hidden">
        <div className="hidden grid-cols-[minmax(200px,1.2fr)_2fr_repeat(3,72px)] gap-x-4 border-b border-border bg-surface-2/60 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-subtle md:grid">
          <span>Feature</span>
          <span>Distribution across suppliers</span>
          <Tip content="NDC Implemented / total suppliers">
            <span className="text-right">Impl.</span>
          </Tip>
          <Tip content="Supplier support Supported or Inferred">
            <span className="text-right">Supported</span>
          </Tip>
          <Tip content="Derived: supported/inferred but NDC Partial or Not implemented">
            <span className="text-right">Gaps</span>
          </Tip>
        </div>
        {rows.length ? (
          <ul>
            {rows.map(({ row, list, sum }) => (
              <FeatureRow
                key={row.key}
                row={row}
                list={list}
                sum={sum}
                open={open.has(row.key)}
                onToggle={() =>
                  setOpen((s) => {
                    const n = new Set(s);
                    if (n.has(row.key)) n.delete(row.key);
                    else n.add(row.key);
                    return n;
                  })
                }
              />
            ))}
          </ul>
        ) : (
          <EmptyState title="No features match" />
        )}
      </Card>
    </div>
  );
}

export function FeaturesView() {
  return <DataGate>{(model) => <FeaturesContent model={model} />}</DataGate>;
}
