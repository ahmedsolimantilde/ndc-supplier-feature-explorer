"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import type { Dataset, Feature, Supplier, SyncStatus } from "@/lib/domain/schema";
import { groupBySupplier, orderedAreas, summarize, uniqueFeatures, type FeatureRowKey, type Summary } from "@/lib/domain/metrics";
import { buildSearchIndex, type SearchIndex } from "@/lib/domain/search";
import { WrongPasswordError } from "@/lib/crypto";
import { STATIC_MODE } from "@/lib/runtime";
import { fetchStaticDataset, fetchStaticStatus, LockedError } from "./static-data";

const STATUS_POLL_MS = 15_000;
/** Static mode: the published snapshot changes at most every few minutes. */
const STATIC_STATUS_POLL_MS = 60_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { accept: "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Request failed (${res.status})`, res.status);
  }
  return (await res.json()) as T;
}

/** Small status payload, polled frequently; drives the live indicator and dataset refreshes. */
export function useSyncStatus() {
  return useQuery({
    queryKey: ["sync-status"],
    queryFn: STATIC_MODE ? fetchStaticStatus : () => getJson<SyncStatus>("/api/sync"),
    // Poll quickly while the server is (re)reading the sheet, slower once settled.
    refetchInterval: (q) =>
      STATIC_MODE
        ? STATIC_STATUS_POLL_MS
        : q.state.data && (q.state.data.state === "initializing" || q.state.data.state === "syncing")
          ? 2000
          : STATUS_POLL_MS,
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
}

/** Full dataset. Re-fetched only when the server reports a new content version. */
export function useDataset() {
  const qc = useQueryClient();
  const status = useSyncStatus();
  const query = useQuery({
    queryKey: ["dataset"],
    queryFn: STATIC_MODE
      ? fetchStaticDataset
      : async () => {
          const ds = await getJson<Dataset>("/api/dataset");
          void qc.invalidateQueries({ queryKey: ["sync-status"] });
          return ds;
        },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: (count, err) =>
      count < 6 &&
      !(err instanceof LockedError || err instanceof WrongPasswordError) &&
      (!(err instanceof ApiError) || err.status >= 500),
    retryDelay: (n) => Math.min(15_000, 1000 * 2 ** n),
  });
  const serverVersion = status.data?.version;
  const localVersion = query.data?.version;
  useEffect(() => {
    if (serverVersion && localVersion && serverVersion !== localVersion) {
      void qc.invalidateQueries({ queryKey: ["dataset"] });
    }
  }, [serverVersion, localVersion, qc]);
  return query;
}

export function useRefresh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<SyncStatus & { throttled: boolean }> =>
      STATIC_MODE
        ? // No server to re-read the sheet: check for a newer published snapshot instead.
          { ...(await fetchStaticStatus()), throttled: false }
        : getJson<SyncStatus & { throttled: boolean }>("/api/sync", { method: "POST" }),
    onSuccess: (status) => {
      qc.setQueryData(["sync-status"], status);
      // Static mode: useDataset reloads only when the published version differs.
      if (!STATIC_MODE) void qc.invalidateQueries({ queryKey: ["dataset"] });
    },
  });
}

export interface Model {
  ds: Dataset;
  suppliers: Supplier[];
  supplierById: Map<string, Supplier>;
  featuresBySupplier: Map<string, Feature[]>;
  featureById: Map<string, Feature>;
  /** Cross-supplier matrix: feature key → supplierId → Feature. */
  matrix: Map<string, Map<string, Feature>>;
  rows: FeatureRowKey[];
  areas: string[];
  reviewValues: string[];
  summary: Summary;
  summaryBySupplier: Map<string, Summary>;
  searchIndex: SearchIndex;
}

export function buildModel(ds: Dataset): Model {
  const featuresBySupplier = groupBySupplier(ds.features);
  const matrix = new Map<string, Map<string, Feature>>();
  for (const f of ds.features) {
    let m = matrix.get(f.key);
    if (!m) {
      m = new Map();
      matrix.set(f.key, m);
    }
    if (!m.has(f.supplierId)) m.set(f.supplierId, f);
  }
  const reviewValues = [...new Set(ds.features.map((f) => f.review.raw).filter(Boolean))].sort();
  return {
    ds,
    suppliers: ds.suppliers,
    supplierById: new Map(ds.suppliers.map((s) => [s.id, s])),
    featuresBySupplier,
    featureById: new Map(ds.features.map((f) => [f.id, f])),
    matrix,
    rows: uniqueFeatures(ds.features),
    areas: orderedAreas(ds.suppliers),
    reviewValues,
    summary: summarize(ds.features),
    summaryBySupplier: new Map(ds.suppliers.map((s) => [s.id, summarize(featuresBySupplier.get(s.id) ?? [])])),
    searchIndex: buildSearchIndex(ds.suppliers, ds.features),
  };
}

export function useModel(): { model: Model | null; query: ReturnType<typeof useDataset> } {
  const query = useDataset();
  const model = useMemo(() => (query.data ? buildModel(query.data) : null), [query.data]);
  return { model, query };
}
