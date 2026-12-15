"use client";

import { ListTree, Shrink, Expand } from "lucide-react";
import { useMemo } from "react";
import type { Model } from "@/lib/client/data";
import { useUrlFilter } from "@/lib/client/url-state";
import { isFilterActive, matchesFilter } from "@/lib/domain/filters";
import { DataGate } from "@/components/shell/data-gate";
import { FilterBar } from "@/components/explorer/filter-bar";
import { areaKey, SupplierTree, supplierKey, useTreeExpansion } from "@/components/explorer/supplier-tree";
import { Legend, NDC_COLOR, SUPPORT_COLOR } from "@/components/status/status";
import { Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";

function ExplorerContent({ model }: { model: Model }) {
  const [filter] = useUrlFilter();
  const active = isFilterActive(filter);
  const features = useMemo(() => model.ds.features.filter((f) => matchesFilter(f, filter)), [model, filter]);
  // Auto-expand matching branches when a filter narrows the tree to a readable size.
  const exp = useTreeExpansion(active && features.length <= 400);
  const allKeys = useMemo(() => model.suppliers.flatMap((s) => [supplierKey(s.id), ...s.areas.map((a) => areaKey(s.id, a))]), [model]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Supplier Explorer"
        title="Supplier → category → feature"
        description="Expand any supplier to browse its feature categories, statuses, details and notes. Click a feature to read its details inline, or open the inspector for the full record and source link."
        actions={
          <>
            <Button variant="outline" onClick={() => exp.expandAll(model.suppliers.map((s) => supplierKey(s.id)))}>
              <Expand className="size-4" /> Expand suppliers
            </Button>
            <Button variant="outline" onClick={() => exp.expandAll(allKeys)}>
              <ListTree className="size-4" /> Expand all
            </Button>
            <Button variant="ghost" onClick={() => exp.collapseAll(allKeys)}>
              <Shrink className="size-4" /> Collapse
            </Button>
          </>
        }
      />
      <Card className="p-4">
        <FilterBar model={model} scope={model.ds.features} showSupplier />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <span className="text-xs font-medium text-muted">Supplier support (outlined):</span>
            <Legend
              items={[
                { label: "Supported", color: SUPPORT_COLOR.supported },
                { label: "Inferred", color: SUPPORT_COLOR.inferred },
                { label: "Unsupported", color: SUPPORT_COLOR.unsupported },
                { label: "Unknown", color: SUPPORT_COLOR.unknown },
              ]}
            />
            <span className="text-xs font-medium text-muted">NDC status (filled):</span>
            <Legend
              items={[
                { label: "Implemented", color: NDC_COLOR.implemented },
                { label: "Partial", color: NDC_COLOR.partial },
                { label: "Not implemented", color: NDC_COLOR.not_implemented },
                { label: "Unsupported", color: NDC_COLOR.unsupported },
                { label: "Unknown", color: NDC_COLOR.unknown },
              ]}
            />
          </div>
          <span className="text-xs tabular-nums text-muted">
            {features.length} of {model.ds.features.length} feature checks
          </span>
        </div>
      </Card>
      <Card className="p-3 sm:p-4">
        {features.length ? (
          <SupplierTree model={model} suppliers={model.suppliers} features={features} exp={exp} />
        ) : (
          <EmptyState title="No features match these filters">Try removing a filter or searching for a different term.</EmptyState>
        )}
      </Card>
    </div>
  );
}

export function ExplorerView() {
  return <DataGate>{(model) => <ExplorerContent model={model} />}</DataGate>;
}
