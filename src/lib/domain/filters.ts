import type { Feature, NdcKind, SupportKind } from "./schema";
import { isSupportPositive, norm } from "./status";

export interface FeatureFilter {
  q: string;
  support: SupportKind[];
  ndc: NdcKind[];
  /** Raw review values; "(none)" selects rows without a review flag. */
  review: string[];
  areas: string[];
  suppliers: string[];
  /** Derived: supplier support Supported/Inferred but NDC Partial/Not implemented. */
  gapsOnly: boolean;
}

export const EMPTY_FILTER: FeatureFilter = { q: "", support: [], ndc: [], review: [], areas: [], suppliers: [], gapsOnly: false };

export const NO_REVIEW = "(none)";

export function featureText(f: Feature): string {
  return norm([f.supplierName, f.sheetTitle, f.area, f.name, f.support.raw, f.ndc.raw, f.review.raw, f.details, ...Object.values(f.extra)].join(" "));
}

export function matchesQuery(f: Feature, q: string): boolean {
  const terms = norm(q).split(" ").filter(Boolean);
  if (terms.length === 0) return true;
  const text = featureText(f);
  return terms.every((t) => text.includes(t));
}

export function matchesFilter(f: Feature, flt: FeatureFilter): boolean {
  if (flt.suppliers.length && !flt.suppliers.includes(f.supplierId)) return false;
  if (flt.areas.length && !flt.areas.includes(f.area)) return false;
  if (flt.support.length && !flt.support.includes(f.support.kind)) return false;
  if (flt.ndc.length && !flt.ndc.includes(f.ndc.kind)) return false;
  if (flt.review.length && !flt.review.includes(f.review.raw || NO_REVIEW)) return false;
  if (flt.gapsOnly && !(isSupportPositive(f.support.kind) && (f.ndc.kind === "partial" || f.ndc.kind === "not_implemented")))
    return false;
  return matchesQuery(f, flt.q);
}

export function isFilterActive(flt: FeatureFilter): boolean {
  return Boolean(flt.q || flt.support.length || flt.ndc.length || flt.review.length || flt.areas.length || flt.suppliers.length || flt.gapsOnly);
}
