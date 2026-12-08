"use client";

import dynamic from "next/dynamic";
import { Workflow } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { Model } from "@/lib/client/data";
import { DataGate } from "@/components/shell/data-gate";
import { SupplierTree, useTreeExpansion } from "@/components/explorer/supplier-tree";
import { Button, Card, Skeleton } from "@/components/ui/primitives";

const GraphExplorer = dynamic(() => import("@/components/graph/graph-explorer").then((m) => m.GraphExplorer), {
  ssr: false,
  loading: () => <Skeleton className="h-[calc(100dvh-56px)] w-full rounded-none" />,
});

function useIsSmallScreen() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(max-width: 767px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
}

function MobileTree({ model, onShowGraph }: { model: Model; onShowGraph: () => void }) {
  const exp = useTreeExpansion(false);
  const features = useMemo(() => model.ds.features, [model]);
  return (
    <div className="space-y-4 px-4 py-6">
      <div>
        <div className="mb-1 text-xs font-medium uppercase tracking-wider text-primary">Interactive Graph</div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">Supplier hierarchy</h1>
        <p className="mt-1 text-sm text-muted">On small screens the graph is shown as an expandable tree with the same hierarchy and details.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={onShowGraph}>
          <Workflow className="size-4" /> Show graph anyway
        </Button>
      </div>
      <Card className="p-2">
        <SupplierTree model={model} suppliers={model.suppliers} features={features} exp={exp} />
      </Card>
    </div>
  );
}

function GraphContent({ model }: { model: Model }) {
  const small = useIsSmallScreen();
  const [force, setForce] = useState(false);
  if (small && !force) return <MobileTree model={model} onShowGraph={() => setForce(true)} />;
  return <GraphExplorer model={model} />;
}

export function GraphView() {
  return (
    <DataGate>{(model) => <GraphContent model={model} />}</DataGate>
  );
}
