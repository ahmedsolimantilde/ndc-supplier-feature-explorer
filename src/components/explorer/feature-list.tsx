"use client";

import { useInspector } from "@/lib/client/url-state";
import type { Feature } from "@/lib/domain/schema";
import { FeatureStatus } from "@/components/status/status";
import { cn } from "@/lib/utils";

/** Compact clickable list of features (opens the inspector). */
export function FeatureList({ features, showSupplier = false, empty = "None", max, className }: { features: Feature[]; showSupplier?: boolean; empty?: string; max?: number; className?: string }) {
  const { open } = useInspector();
  const shown = max ? features.slice(0, max) : features;
  if (!features.length) return <p className="px-1 py-3 text-sm text-muted">{empty}</p>;
  return (
    <ul className={cn("divide-y divide-border", className)}>
      {shown.map((f) => (
        <li key={f.id}>
          <button onClick={() => open(f.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2 text-left hover:bg-surface-2">
            <span className="min-w-0 flex-1 basis-40">
              <span className="block truncate text-sm font-medium text-text">{f.name}</span>
              <span className="block truncate text-xs text-muted">
                {showSupplier ? `${f.supplierName} · ` : ""}
                {f.area}
                {f.details ? ` — ${f.details}` : ""}
              </span>
            </span>
            <FeatureStatus f={f} size="sm" />
          </button>
        </li>
      ))}
      {max && features.length > max && <li className="px-1 py-2 text-xs text-muted">+ {features.length - max} more</li>}
    </ul>
  );
}
