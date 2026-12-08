"use client";

import { useSearchParams } from "next/navigation";
import { Download, GitCompareArrows } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import type { Model } from "@/lib/client/data";
import { enc, list, useInspector, useSetParams } from "@/lib/client/url-state";
import { buildComparison, comparisonCsv, type CompareMode } from "@/lib/domain/compare";
import type { NdcKind, SupportKind } from "@/lib/domain/schema";
import { NDC_LABEL, NDC_ORDER, SUPPORT_LABEL, SUPPORT_ORDER } from "@/lib/domain/status";
import { DataGate } from "@/components/shell/data-gate";
import { NDC_COLOR, NdcChip, ReviewBadge, SUPPORT_COLOR, SupportChip } from "@/components/status/status";
import { Button, Card, CardHeader, EmptyState, MultiSelect, PageHeader, SearchInput, Segmented, Tip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

function CompareContent({ model }: { model: Model }) {
  const params = useSearchParams();
  const setParams = useSetParams();
  const { open: inspect } = useInspector();
  const selected = useMemo(() => {
    const fromUrl = list(params.get("s")).filter((id) => model.supplierById.has(id));
    return fromUrl.length ? fromUrl : model.suppliers.slice(0, Math.min(4, model.suppliers.length)).map((s) => s.id);
  }, [params, model]);
  const mode = (params.get("mode") as CompareMode) || "both";
  const areas = list(params.get("area"));
  const ndc = list(params.get("ndc")) as NdcKind[];
  const support = list(params.get("support")) as SupportKind[];
  const diffOnly = params.get("diff") === "1";
  const missingOnly = params.get("missing") === "1";
  const [q, setQ] = useState("");

  const cmp = useMemo(
    () => buildComparison(model.rows, model.matrix, selected, { areas, ndc, support, diffOnly, missingOnly, q, mode }),
    [model, selected, areas, ndc, support, diffOnly, missingOnly, q, mode],
  );
  const suppliers = selected.map((id) => model.supplierById.get(id)!);

  const exportCsv = () => {
    const csv = comparisonCsv(cmp.rows, suppliers, model.matrix);
    const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ndc-supplier-comparison-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Supplier Comparison"
        title="Capability matrix"
        description="Compare suppliers side by side. Supplier capability and NDC implementation are shown as separate dimensions. Click any cell for full details."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!cmp.rows.length}>
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelect
            label={`Suppliers (${selected.length})`}
            value={selected}
            onChange={(v) => setParams({ s: enc(v) })}
            options={model.suppliers.map((s) => ({ value: s.id, label: s.name }))}
          />
          <Button size="sm" variant="ghost" onClick={() => setParams({ s: enc(model.suppliers.map((s) => s.id)) })}>
            Select all
          </Button>
          <Segmented
            label="Show"
            value={mode}
            onChange={(m) => setParams({ mode: m === "both" ? null : m })}
            options={[
              { value: "both", label: "Both" },
              { value: "ndc", label: "NDC status" },
              { value: "support", label: "Supplier support" },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Filter features…" className="w-full sm:w-60" />
          <MultiSelect label="Area" value={areas} onChange={(v) => setParams({ area: enc(v) })} options={model.areas.map((a) => ({ value: a, label: a }))} />
          <MultiSelect<SupportKind>
            label="Supplier support"
            value={support}
            onChange={(v) => setParams({ support: enc(v) })}
            options={SUPPORT_ORDER.filter((k) => model.summary.support[k] > 0).map((k) => ({ value: k, label: SUPPORT_LABEL[k], color: SUPPORT_COLOR[k] }))}
          />
          <MultiSelect<NdcKind>
            label="NDC status"
            value={ndc}
            onChange={(v) => setParams({ ndc: enc(v) })}
            options={NDC_ORDER.filter((k) => model.summary.ndc[k] > 0).map((k) => ({ value: k, label: NDC_LABEL[k], color: NDC_COLOR[k] }))}
          />
          <Tip content="Rows where the selected suppliers do not all have the same value">
            <button
              aria-pressed={diffOnly}
              onClick={() => setParams({ diff: diffOnly ? null : "1" })}
              className={cn("h-9 rounded-lg border px-3 text-sm", diffOnly ? "border-primary/50 bg-primary-soft text-primary" : "border-border bg-surface hover:bg-surface-2")}
            >
              Differences only
            </button>
          </Tip>
          <Tip content="Rows implemented in NDC for at least one selected supplier but not for another">
            <button
              aria-pressed={missingOnly}
              onClick={() => setParams({ missing: missingOnly ? null : "1" })}
              className={cn("h-9 rounded-lg border px-3 text-sm", missingOnly ? "border-primary/50 bg-primary-soft text-primary" : "border-border bg-surface hover:bg-surface-2")}
            >
              Missing capabilities
            </button>
          </Tip>
        </div>
        <p className="text-xs text-muted">
          {cmp.rows.length} of {model.rows.length} features · ndc filter / support filter match rows where any selected supplier has that value
        </p>
      </Card>

      {suppliers.length > 0 && (
        <Card>
          <CardHeader title="Missing capability analysis" description="Features NDC implements for another selected supplier but not (fully) for this one, within the current filter" />
          <div className="grid gap-2 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-4">
            {suppliers.map((s) => (
              <div key={s.id} className="rounded-xl border border-border bg-surface-2/50 p-3">
                <div className="truncate text-sm font-semibold text-text">{s.name}</div>
                <div className="mt-1 flex items-baseline gap-3 text-xs text-muted">
                  <span>
                    <b className="text-base tabular-nums text-text">{cmp.implemented.get(s.id) ?? 0}</b> implemented
                  </span>
                  <span>
                    <b className="text-base tabular-nums text-[var(--t-not-implemented)]">{cmp.missing.get(s.id) ?? 0}</b> missing
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        {suppliers.length === 0 ? (
          <EmptyState icon={<GitCompareArrows className="size-6" />} title="Select suppliers to compare" />
        ) : cmp.rows.length === 0 ? (
          <EmptyState title="No features match these filters" />
        ) : (
          <div className="relative max-h-[75vh] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 top-0 z-30 min-w-44 border-b border-r border-border bg-surface px-3 py-2.5 text-left text-xs font-semibold text-muted sm:min-w-56">
                    Feature
                  </th>
                  {suppliers.map((s) => (
                    <th key={s.id} scope="col" className="sticky top-0 z-20 min-w-36 border-b border-border bg-surface px-3 py-2.5 text-left text-xs font-semibold text-text">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cmp.rows.map((r) => {
                  return (
                    <Fragment key={r.key}>
                      {r.firstInArea && (
                        <tr>
                          <th colSpan={suppliers.length + 1} scope="colgroup" className="sticky left-0 border-b border-border bg-surface-2 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-primary">
                            {r.area}
                          </th>
                        </tr>
                      )}
                      <tr className="group">
                        <th scope="row" className="sticky left-0 z-10 border-b border-r border-border bg-surface px-3 py-2 text-left font-medium text-text group-hover:bg-surface-2">
                          <span className="line-clamp-2">{r.name}</span>
                        </th>
                        {suppliers.map((s) => {
                          const f = model.matrix.get(r.key)?.get(s.id);
                          return (
                            <td key={s.id} className="border-b border-border px-2 py-1.5 align-top group-hover:bg-surface-2/60">
                              {f ? (
                                <Tip content={f.details || undefined}>
                                  <button onClick={() => inspect(f.id)} className="flex w-full flex-col items-start gap-1 rounded-lg p-1 text-left hover:bg-surface-3/60" aria-label={`${s.name} – ${r.name}`}>
                                    {mode !== "ndc" && <SupportChip kind={f.support.kind} raw={f.support.raw} size="sm" />}
                                    {mode !== "support" && <NdcChip kind={f.ndc.kind} raw={f.ndc.raw} size="sm" />}
                                    <ReviewBadge kind={f.review.kind} raw={f.review.raw} />
                                  </button>
                                </Tip>
                              ) : (
                                <span className="px-1 text-xs text-subtle" title="This feature is not listed on the supplier's worksheet">
                                  Not listed
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function CompareView() {
  return <DataGate>{(model) => <CompareContent model={model} />}</DataGate>;
}
