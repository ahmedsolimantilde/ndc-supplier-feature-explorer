"use client";

import { FilterX } from "lucide-react";
import type { Model } from "@/lib/client/data";
import { useUrlFilter } from "@/lib/client/url-state";
import { isFilterActive, NO_REVIEW } from "@/lib/domain/filters";
import type { Feature, NdcKind, SupportKind } from "@/lib/domain/schema";
import { NDC_LABEL, NDC_ORDER, SUPPORT_LABEL, SUPPORT_ORDER } from "@/lib/domain/status";
import { NDC_COLOR, SUPPORT_COLOR } from "@/components/status/status";
import { Button, MultiSelect, SearchInput, Tip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function FilterBar({
  model,
  scope,
  showSupplier = false,
  className,
  placeholder = "Search features, details, notes…",
}: {
  model: Model;
  scope: Feature[];
  showSupplier?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const [filter, update, reset] = useUrlFilter();
  const count = <T extends string>(fn: (f: Feature) => T, v: T) => scope.reduce((n, f) => n + (fn(f) === v ? 1 : 0), 0);
  const areas = [...new Set(scope.map((f) => f.area))];
  const reviews = [...new Set(scope.map((f) => f.review.raw).filter(Boolean))].sort();
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <SearchInput value={filter.q} onChange={(q) => update({ q })} placeholder={placeholder} className="w-full sm:w-72" />
      {showSupplier && (
        <MultiSelect
          label="Supplier"
          value={filter.suppliers}
          onChange={(suppliers) => update({ suppliers })}
          options={model.suppliers.map((s) => ({ value: s.id, label: s.name }))}
        />
      )}
      <MultiSelect label="Area" value={filter.areas} onChange={(areas) => update({ areas })} options={areas.map((a) => ({ value: a, label: a, count: count((f) => f.area, a) }))} />
      <MultiSelect<SupportKind>
        label="Supplier support"
        value={filter.support}
        onChange={(support) => update({ support })}
        options={SUPPORT_ORDER.filter((k) => count((f) => f.support.kind, k) > 0).map((k) => ({ value: k, label: SUPPORT_LABEL[k], color: SUPPORT_COLOR[k], count: count((f) => f.support.kind, k) }))}
      />
      <MultiSelect<NdcKind>
        label="NDC status"
        value={filter.ndc}
        onChange={(ndc) => update({ ndc })}
        options={NDC_ORDER.filter((k) => count((f) => f.ndc.kind, k) > 0).map((k) => ({ value: k, label: NDC_LABEL[k], color: NDC_COLOR[k], count: count((f) => f.ndc.kind, k) }))}
      />
      <MultiSelect
        label="Review"
        value={filter.review}
        onChange={(review) => update({ review })}
        options={[
          ...reviews.map((r) => ({ value: r, label: r, count: count((f) => f.review.raw, r) })),
          { value: NO_REVIEW, label: "No review flag", count: count((f) => f.review.raw || NO_REVIEW, NO_REVIEW) },
        ]}
      />
      <Tip content="Derived: supplier support Supported/Inferred while NDC is Partial or Not implemented.">
        <button
          onClick={() => update({ gapsOnly: !filter.gapsOnly })}
          aria-pressed={filter.gapsOnly}
          className={cn(
            "h-9 rounded-lg border px-3 text-sm transition-colors",
            filter.gapsOnly ? "border-[var(--c-partial)] bg-[var(--s-partial)] text-[var(--t-partial)]" : "border-border bg-surface text-text hover:bg-surface-2",
          )}
        >
          Supported gaps
        </button>
      </Tip>
      {isFilterActive(filter) && (
        <Button variant="ghost" onClick={reset}>
          <FilterX className="size-4" /> Reset
        </Button>
      )}
    </div>
  );
}
