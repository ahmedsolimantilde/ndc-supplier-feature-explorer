"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { FeatureFilter } from "@/lib/domain/filters";
import type { NdcKind, SupportKind } from "@/lib/domain/schema";

/** Updates URL search params without scrolling. */
export function useSetParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, params],
  );
}

// "|" is used as the list separator because area/feature names may contain commas.
export const list = (v: string | null) => (v ? v.split("|").filter(Boolean) : []);
export const enc = (xs: string[]) => (xs.length ? xs.join("|") : null);

/** Feature filter persisted in the URL so filtered views can be shared. */
export function useUrlFilter(): [FeatureFilter, (patch: Partial<FeatureFilter>) => void, () => void] {
  const params = useSearchParams();
  const setParams = useSetParams();
  const filter = useMemo<FeatureFilter>(
    () => ({
      q: params.get("q") ?? "",
      support: list(params.get("support")) as SupportKind[],
      ndc: list(params.get("ndc")) as NdcKind[],
      review: list(params.get("review")),
      areas: list(params.get("area")),
      suppliers: list(params.get("supplier")),
      gapsOnly: params.get("gaps") === "1",
    }),
    [params],
  );
  const update = useCallback(
    (patch: Partial<FeatureFilter>) => {
      const p: Record<string, string | null> = {};
      if ("q" in patch) p.q = patch.q || null;
      if (patch.support) p.support = enc(patch.support);
      if (patch.ndc) p.ndc = enc(patch.ndc);
      if (patch.review) p.review = enc(patch.review);
      if (patch.areas) p.area = enc(patch.areas);
      if (patch.suppliers) p.supplier = enc(patch.suppliers);
      if ("gapsOnly" in patch) p.gaps = patch.gapsOnly ? "1" : null;
      setParams(p);
    },
    [setParams],
  );
  const reset = useCallback(
    () => setParams({ q: null, support: null, ndc: null, review: null, area: null, supplier: null, gaps: null }),
    [setParams],
  );
  return [filter, update, reset];
}

/** The feature inspector is driven by `?inspect=<Sheet>!<row>` so it can be deep-linked. */
export function useInspector() {
  const params = useSearchParams();
  const setParams = useSetParams();
  const id = params.get("inspect");
  const open = useCallback((featureId: string) => setParams({ inspect: featureId }), [setParams]);
  const close = useCallback(() => setParams({ inspect: null }), [setParams]);
  return { id, open, close };
}
