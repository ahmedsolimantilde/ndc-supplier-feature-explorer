"use client";

import Link from "next/link";
import { ArrowUpRight, Boxes, ChevronRight, ExternalLink, FileSpreadsheet, Info, Layers, Network, PanelRight, StickyNote } from "lucide-react";
import { memo, useCallback, useMemo, useState } from "react";
import type { Model } from "@/lib/client/data";
import { useInspector } from "@/lib/client/url-state";
import { summarize } from "@/lib/domain/metrics";
import type { Feature, Supplier } from "@/lib/domain/schema";
import { DistributionBar, FeatureStatus, ndcSegments } from "@/components/status/status";
import { RichText } from "@/components/shell/inspector";
import { Tip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { supplierHref } from "@/lib/runtime";

export interface TreeExpansion {
  isOpen: (key: string) => boolean;
  toggle: (key: string) => void;
  expandAll: (keys: string[]) => void;
  collapseAll: (keys: string[]) => void;
}

/**
 * Expansion state with "auto-open" support: while a filter is active, nodes are open unless the user
 * closed them; otherwise they are closed unless the user opened them.
 */
export function useTreeExpansion(autoOpen: boolean, initial: string[] = []): TreeExpansion {
  const [opened, setOpened] = useState<Set<string>>(() => new Set(initial));
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  // Auto-open applies to supplier/area branches only – feature detail panels open on demand.
  const auto = useCallback((k: string) => autoOpen && !k.startsWith("f:"), [autoOpen]);
  const isOpen = useCallback((k: string) => opened.has(k) || (auto(k) && !closed.has(k)), [opened, closed, auto]);
  const toggle = useCallback(
    (k: string) => {
      const open = opened.has(k) || (auto(k) && !closed.has(k));
      setOpened((s) => {
        const n = new Set(s);
        if (open) n.delete(k);
        else n.add(k);
        return n;
      });
      setClosed((s) => {
        const n = new Set(s);
        if (open) n.add(k);
        else n.delete(k);
        return n;
      });
    },
    [opened, closed, auto],
  );
  const expandAll = useCallback((keys: string[]) => {
    setOpened(new Set(keys));
    setClosed(new Set());
  }, []);
  const collapseAll = useCallback((keys: string[]) => {
    setOpened(new Set());
    setClosed(new Set(keys));
  }, []);
  return { isOpen, toggle, expandAll, collapseAll };
}

export const supplierKey = (id: string) => `s:${id}`;
export const areaKey = (id: string, area: string) => `a:${id}:${area}`;
export const featureKey = (id: string) => `f:${id}`;

function Chevron({ open }: { open: boolean }) {
  return <ChevronRight className={cn("size-4 shrink-0 text-subtle transition-transform duration-150", open && "rotate-90")} aria-hidden />;
}

const FeatureNode = memo(function FeatureNode({ f, open, onToggle }: { f: Feature; open: boolean; onToggle: () => void }) {
  const { open: inspect } = useInspector();
  return (
    <li role="treeitem" aria-expanded={open} aria-level={4} aria-selected={false}>
      <div className={cn("group flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg py-1.5 pl-2 pr-2 hover:bg-surface-2", open && "bg-surface-2")}>
        <button onClick={onToggle} className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-left" aria-label={`${f.name}: ${open ? "hide" : "show"} details`}>
          <Chevron open={open} />
          <span className="truncate text-sm text-text">{f.name}</span>
          {f.details && (
            <Tip content={f.details}>
              <StickyNote className="size-3.5 shrink-0 text-subtle" aria-label="Has details" />
            </Tip>
          )}
        </button>
        <div className="flex items-center gap-2 pl-6 sm:pl-0">
          <FeatureStatus f={f} size="sm" />
          <Tip content="Open in inspector">
            <button onClick={() => inspect(f.id)} className="rounded-md p-1 text-subtle opacity-70 hover:bg-surface-3 hover:text-text group-hover:opacity-100" aria-label={`Inspect ${f.name}`}>
              <PanelRight className="size-3.5" />
            </button>
          </Tip>
        </div>
      </div>
      {open && (
        <div className="mb-2 ml-8 mr-2 mt-1 animate-fade-in rounded-xl border border-border bg-surface p-3">
          {f.details ? <RichText text={f.details} /> : <p className="text-sm text-muted">No details recorded in the workbook.</p>}
          {Object.entries(f.extra).map(([k, v]) => (
            <p key={k} className="mt-2 text-sm">
              <span className="font-medium text-muted">{k}: </span>
              {v}
            </p>
          ))}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <button onClick={() => inspect(f.id)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              <Info className="size-3.5" aria-hidden /> Full details
            </button>
            <a href={f.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-text">
              <FileSpreadsheet className="size-3.5" aria-hidden /> {f.sheetTitle}!{f.row} <ExternalLink className="size-3" aria-hidden />
            </a>
          </div>
        </div>
      )}
    </li>
  );
});

function AreaNode({ supplier, area, features, all, exp }: { supplier: Supplier; area: string; features: Feature[]; all: Feature[]; exp: TreeExpansion }) {
  const key = areaKey(supplier.id, area);
  const open = exp.isOpen(key);
  // Category statistics always describe the whole category, not just the filtered rows.
  const areaAll = useMemo(() => all.filter((f) => f.area === area), [all, area]);
  const sum = useMemo(() => summarize(areaAll), [areaAll]);
  return (
    <li role="treeitem" aria-expanded={open} aria-level={3} aria-selected={false} id={`area-${supplier.id}-${area.replace(/\W+/g, "-")}`}>
      <button onClick={() => exp.toggle(key)} className="flex w-full items-center gap-2 rounded-lg py-1.5 pl-2 pr-2 text-left hover:bg-surface-2">
        <Chevron open={open} />
        <Layers className="size-4 shrink-0 text-[var(--c-inferred)]" aria-hidden />
        <span className="text-sm font-medium text-text">{area}</span>
        <span className="rounded-full bg-surface-3 px-1.5 text-[11px] tabular-nums text-muted">
          {features.length === areaAll.length ? features.length : `${features.length} of ${areaAll.length}`}
        </span>
        <span className="flex-1" />
        <span className="hidden w-32 sm:block">
          <DistributionBar segments={ndcSegments(sum.ndc)} height={6} />
        </span>
        <span className="w-10 text-right text-xs tabular-nums text-muted">{Math.round(sum.coverage * 100)}%</span>
      </button>
      {open && (
        <ul role="group" className="tree-guide ml-[15px] pl-3">
          {features.map((f) => (
            <FeatureNode key={f.id} f={f} open={exp.isOpen(featureKey(f.id))} onToggle={() => exp.toggle(featureKey(f.id))} />
          ))}
        </ul>
      )}
    </li>
  );
}

function SupplierNode({ supplier, features, all, exp, model }: { supplier: Supplier; features: Feature[]; all: Feature[]; exp: TreeExpansion; model: Model }) {
  const key = supplierKey(supplier.id);
  const open = exp.isOpen(key);
  const sum = model.summaryBySupplier.get(supplier.id)!;
  const byArea = useMemo(() => {
    const m = new Map<string, Feature[]>();
    for (const f of features) {
      const arr = m.get(f.area);
      if (arr) arr.push(f);
      else m.set(f.area, [f]);
    }
    return m;
  }, [features]);
  return (
    <li role="treeitem" aria-expanded={open} aria-level={2} aria-selected={false} className="[content-visibility:auto] [contain-intrinsic-size:auto_52px]">
      <div className={cn("flex items-center gap-2 rounded-xl border border-transparent py-2 pl-2 pr-3 hover:border-border hover:bg-surface", open && "border-border bg-surface shadow-card")}>
        <button onClick={() => exp.toggle(key)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-label={`${supplier.name}: ${open ? "collapse" : "expand"}`}>
          <Chevron open={open} />
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Boxes className="size-4" aria-hidden />
          </span>
          <span className="truncate text-sm font-semibold text-text">{supplier.name}</span>
          {supplier.notes.length > 0 && (
            <Tip content={supplier.notes.map((n) => n.text).join(" · ")}>
              <StickyNote className="size-3.5 shrink-0 text-[var(--c-partial)]" aria-label="Supplier note" />
            </Tip>
          )}
          {features.length !== all.length && <span className="shrink-0 text-xs text-muted">{features.length} of {all.length}</span>}
        </button>
        <span className="hidden w-40 md:block">
          <DistributionBar segments={ndcSegments(sum.ndc)} height={6} />
        </span>
        <span className="hidden w-24 text-right text-xs tabular-nums text-muted sm:block">
          {sum.ndc.implemented}/{sum.checks} impl.
        </span>
        <Tip content="Open supplier page">
          <Link href={supplierHref(supplier.id)} className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-primary" aria-label={`Open ${supplier.name} page`}>
            <ArrowUpRight className="size-4" />
          </Link>
        </Tip>
      </div>
      {open && (
        <ul role="group" className="tree-guide ml-[15px] mt-1 pl-3">
          {supplier.areas
            .filter((a) => byArea.has(a))
            .map((a) => (
              <AreaNode key={a} supplier={supplier} area={a} features={byArea.get(a)!} all={all} exp={exp} />
            ))}
        </ul>
      )}
    </li>
  );
}

/** IATA-XSD-style hierarchical tree: platform → supplier → area → feature. */
export function SupplierTree({
  model,
  suppliers,
  features,
  exp,
  showRoot = true,
}: {
  model: Model;
  suppliers: Supplier[];
  /** Filtered features to display. */
  features: Feature[];
  exp: TreeExpansion;
  showRoot?: boolean;
}) {
  const bySupplier = useMemo(() => {
    const m = new Map<string, Feature[]>();
    for (const f of features) {
      const arr = m.get(f.supplierId);
      if (arr) arr.push(f);
      else m.set(f.supplierId, [f]);
    }
    return m;
  }, [features]);
  const visible = suppliers.filter((s) => bySupplier.has(s.id));
  const nodes = visible.map((s) => (
    <SupplierNode key={s.id} supplier={s} features={bySupplier.get(s.id)!} all={model.featuresBySupplier.get(s.id) ?? []} exp={exp} model={model} />
  ));
  if (!showRoot) {
    return (
      <ul role="tree" aria-label="Supplier features" className="space-y-1">
        {nodes}
      </ul>
    );
  }
  return (
    <ul role="tree" aria-label="NDC supplier hierarchy">
      <li role="treeitem" aria-expanded aria-level={1} aria-selected={false}>
        <div className="mb-2 flex items-center gap-2 px-2 py-1">
          <span className="flex size-8 items-center justify-center rounded-lg bg-navy text-white">
            <Network className="size-4" aria-hidden />
          </span>
          <span className="text-sm font-semibold text-text">NDC Integration Platform</span>
          <span className="text-xs text-muted">
            {visible.length} suppliers · {features.length} features
          </span>
        </div>
        <ul role="group" className="tree-guide ml-[15px] space-y-1 pl-3">
          {nodes}
        </ul>
      </li>
    </ul>
  );
}
