"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import type { Model } from "@/lib/client/data";
import { useSetParams, useUrlFilter } from "@/lib/client/url-state";
import { matchesQuery } from "@/lib/domain/filters";
import type { Feature } from "@/lib/domain/schema";
import { isSupportPositive, norm } from "@/lib/domain/status";
import { DataGate } from "@/components/shell/data-gate";
import { FeatureList } from "@/components/explorer/feature-list";
import { REVIEW_COLOR } from "@/components/status/status";
import { Card, DerivedTag, EmptyState, MultiSelect, OfficialTag, PageHeader, SearchInput } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { supplierHref } from "@/lib/runtime";

interface GapCategory {
  id: string;
  label: string;
  description: string;
  official: boolean;
  color: string;
  test: (f: Feature) => boolean;
}

function categories(model: Model): GapCategory[] {
  const def = (term: string) => model.ds.overview?.definitions.find((d) => norm(d.term) === norm(term))?.definition;
  const base: GapCategory[] = [
    {
      id: "gap",
      label: "Supported gaps",
      description: def("Supported gap") ?? 'Review column = "Gap".',
      official: true,
      color: REVIEW_COLOR.gap,
      test: (f) => f.review.kind === "gap",
    },
    {
      id: "derived",
      label: "Supported, not fully implemented",
      description: "Supplier support is Supported or Inferred while NDC is Partial or Not implemented (includes rows the workbook flags differently, e.g. legacy entries).",
      official: false,
      color: "var(--c-partial)",
      test: (f) => isSupportPositive(f.support.kind) && (f.ndc.kind === "partial" || f.ndc.kind === "not_implemented"),
    },
    {
      id: "verify",
      label: "Needs verification",
      description: 'Review column = "Needs verification".',
      official: true,
      color: REVIEW_COLOR.needs_verification,
      test: (f) => f.review.kind === "needs_verification",
    },
    {
      id: "unknown-support",
      label: "Implemented, supplier support unknown",
      description: "NDC Implemented while supplier support is Unknown or not specified.",
      official: false,
      color: "var(--c-supported)",
      test: (f) => f.ndc.kind === "implemented" && (f.support.kind === "unknown" || f.support.kind === "unspecified"),
    },
    {
      id: "inconsistent",
      label: "Potential inconsistencies",
      description: "Marked Unsupported by the supplier but Implemented/Partial in NDC, or flagged as a discrepancy in the workbook.",
      official: false,
      color: REVIEW_COLOR.discrepancy,
      test: (f) => (f.support.kind === "unsupported" && (f.ndc.kind === "implemented" || f.ndc.kind === "partial")) || f.review.kind === "discrepancy",
    },
  ];
  // Every other review value present in the workbook becomes its own category (dynamic).
  const known = new Set(["gap", "needs_verification"]);
  const others = [...new Set(model.ds.features.filter((f) => f.review.raw && !known.has(f.review.kind)).map((f) => f.review.raw))].sort();
  for (const raw of others) {
    const kind = model.ds.features.find((f) => f.review.raw === raw)!.review.kind;
    base.push({
      id: `review:${raw}`,
      label: raw,
      description: `Review column = "${raw}".`,
      official: true,
      color: REVIEW_COLOR[kind],
      test: (f) => f.review.raw === raw,
    });
  }
  return base;
}

function GapsContent({ model }: { model: Model }) {
  const params = useSearchParams();
  const setParams = useSetParams();
  const [filter, update] = useUrlFilter();
  const cats = useMemo(() => categories(model), [model]);
  const tab = cats.find((c) => c.id === (params.get("tab") ?? "gap")) ?? cats[0];
  const scope = useMemo(
    () => model.ds.features.filter((f) => (!filter.suppliers.length || filter.suppliers.includes(f.supplierId)) && (!filter.q || matchesQuery(f, filter.q))),
    [model, filter],
  );
  const items = scope.filter(tab.test);
  const bySupplier = new Map<string, Feature[]>();
  for (const f of items) {
    const arr = bySupplier.get(f.supplierId);
    if (arr) arr.push(f);
    else bySupplier.set(f.supplierId, [f]);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Gap Analysis"
        title="Implementation gaps & review flags"
        description="Official categories follow the workbook's Review column exactly. Derived categories are analytical views calculated by this app and are labelled as such."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cats.map((c) => {
          const n = scope.filter(c.test).length;
          const on = c.id === tab.id;
          return (
            <button
              key={c.id}
              onClick={() => setParams({ tab: c.id })}
              aria-pressed={on}
              className={cn("relative overflow-hidden rounded-2xl border bg-surface p-4 text-left shadow-card transition-all hover:shadow-pop", on ? "border-primary ring-2 ring-primary/20" : "border-border")}
            >
              <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: c.color }} aria-hidden />
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted">{c.label}</span>
                {c.official ? <OfficialTag /> : <DerivedTag />}
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-text">{n}</div>
            </button>
          );
        })}
      </div>
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={filter.q} onChange={(q) => update({ q })} placeholder="Search within gaps…" className="w-full sm:w-72" />
          <MultiSelect label="Supplier" value={filter.suppliers} onChange={(suppliers) => update({ suppliers })} options={model.suppliers.map((s) => ({ value: s.id, label: s.name }))} />
        </div>
        <p className="mt-3 text-sm text-muted">
          <span className="font-medium text-text">{tab.label}:</span> {tab.description}
        </p>
      </Card>
      {items.length === 0 ? (
        <Card>
          <EmptyState title="Nothing in this category">No feature rows match this category with the current filters.</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {[...bySupplier.entries()].map(([sid, list]) => (
            <Card key={sid} className="min-w-0 p-4">
              <div className="mb-1 flex items-center justify-between">
                <Link href={supplierHref(sid)} className="font-semibold text-text hover:text-primary">
                  {model.supplierById.get(sid)?.name}
                </Link>
                <span className="rounded-full bg-surface-2 px-2 text-xs tabular-nums text-muted">{list.length}</span>
              </div>
              <FeatureList features={list} />
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function GapsView() {
  return <DataGate>{(model) => <GapsContent model={model} />}</DataGate>;
}
