"use client";

import { Database, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useModel, type Model } from "@/lib/client/data";
import { Button, Card, EmptyState, Skeleton } from "@/components/ui/primitives";

export function PageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-72" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}

/** Renders children only once the dataset is available; handles loading and failure states. */
export function DataGate({ children }: { children: (model: Model) => ReactNode }) {
  const { model, query } = useModel();
  if (model) return <>{children(model)}</>;
  if (query.isError) {
    return (
      <Card className="mx-auto mt-10 max-w-xl">
        <EmptyState icon={<Database className="size-6" />} title="The workbook could not be loaded">
          <p>{query.error instanceof Error ? query.error.message : "Unknown error"}</p>
          <p className="mt-2 text-xs">No cached data is available, so nothing is shown rather than outdated or invented values.</p>
          <Button className="mt-4" onClick={() => query.refetch()}>
            <RefreshCw className="size-4" /> Try again
          </Button>
        </EmptyState>
      </Card>
    );
  }
  return <PageSkeleton />;
}
