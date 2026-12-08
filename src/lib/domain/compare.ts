import { toCsv } from "@/lib/csv";
import { matchesQuery } from "./filters";
import type { FeatureRowKey } from "./metrics";
import type { Feature, NdcKind, Supplier, SupportKind } from "./schema";

export type CompareMode = "both" | "ndc" | "support";

export interface CompareOptions {
  areas: string[];
  ndc: NdcKind[];
  support: SupportKind[];
  diffOnly: boolean;
  missingOnly: boolean;
  q: string;
  mode: CompareMode;
}

export interface CompareRow extends FeatureRowKey {
  /** True for the first row of an area group (renders a group header). */
  firstInArea: boolean;
}

/**
 * Filters the cross-supplier feature rows for the selected suppliers and computes, per supplier,
 * how many features NDC implements for some other selected supplier but not for this one.
 */
export function buildComparison(
  rows: FeatureRowKey[],
  matrix: Map<string, Map<string, Feature>>,
  supplierIds: string[],
  o: CompareOptions,
): { rows: CompareRow[]; missing: Map<string, number>; implemented: Map<string, number> } {
  const missing = new Map<string, number>(supplierIds.map((id) => [id, 0]));
  const implemented = new Map<string, number>(supplierIds.map((id) => [id, 0]));
  const out: CompareRow[] = [];
  let lastArea: string | null = null;
  for (const r of rows) {
    if (o.areas.length && !o.areas.includes(r.area)) continue;
    const cells = supplierIds.map((id) => matrix.get(r.key)?.get(id));
    const present = cells.filter((c): c is Feature => Boolean(c));
    if (!present.length) continue;
    if (o.q && !present.some((f) => matchesQuery(f, o.q))) continue;
    if (o.ndc.length && !present.some((f) => o.ndc.includes(f.ndc.kind))) continue;
    if (o.support.length && !present.some((f) => o.support.includes(f.support.kind))) continue;
    const sig = (f: Feature | undefined) => (f ? (o.mode === "ndc" ? f.ndc.raw : o.mode === "support" ? f.support.raw : `${f.support.raw}|${f.ndc.raw}`) : "∅");
    if (o.diffOnly && new Set(cells.map(sig)).size <= 1) continue;
    const anyImpl = cells.some((f) => f?.ndc.kind === "implemented");
    const isMissing = (f: Feature | undefined) => anyImpl && f?.ndc.kind !== "implemented";
    if (o.missingOnly && !cells.some(isMissing)) continue;
    supplierIds.forEach((id, i) => {
      if (cells[i]?.ndc.kind === "implemented") implemented.set(id, (implemented.get(id) ?? 0) + 1);
      if (isMissing(cells[i])) missing.set(id, (missing.get(id) ?? 0) + 1);
    });
    out.push({ ...r, firstInArea: r.area !== lastArea });
    lastArea = r.area;
  }
  return { rows: out, missing, implemented };
}

export function comparisonCsv(rows: FeatureRowKey[], suppliers: Supplier[], matrix: Map<string, Map<string, Feature>>): string {
  const header = ["Area", "Feature"];
  for (const s of suppliers) header.push(`${s.name} – Supplier support`, `${s.name} – NDC status`, `${s.name} – Review`, `${s.name} – Details`, `${s.name} – Source row`);
  const body = rows.map((r) => {
    const line: string[] = [r.area, r.name];
    for (const s of suppliers) {
      const f = matrix.get(r.key)?.get(s.id);
      line.push(f?.support.raw ?? "", f?.ndc.raw ?? "", f?.review.raw ?? "", f?.details ?? "", f ? `${f.sheetTitle}!${f.row}` : "Not listed");
    }
    return line;
  });
  return toCsv([header, ...body]);
}
