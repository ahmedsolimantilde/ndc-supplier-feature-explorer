import type { Dataset, Feature, NdcKind, Stat, SupportKind, Supplier } from "./schema";
import { isSupportPositive, NDC_ORDER, norm, SUPPORT_ORDER } from "./status";
import { isFormulaError } from "./parse";

export type Counts<K extends string> = Record<K, number>;

const zero = <K extends string>(keys: K[]): Counts<K> =>
  Object.fromEntries(keys.map((k) => [k, 0])) as Counts<K>;

export interface Summary {
  checks: number;
  ndc: Counts<NdcKind>;
  support: Counts<SupportKind>;
  /** Review column values, verbatim (dynamic). */
  review: Record<string, number>;
  /** Official workbook rule: Review = "Gap". */
  supportedGaps: number;
  /** Official workbook rule: Review = "Needs verification". */
  needsVerification: number;
  /* ---- derived metrics (not defined in the workbook; labelled as such in the UI) ---- */
  /** Implemented / checks. */
  coverage: number;
  /** (Implemented + Partial) / checks. */
  coverageInclPartial: number;
  /** Supplier support Supported or Inferred, NDC Partial or Not implemented. */
  supportedNotFull: number;
  /** Supplier support Supported (confirmed), NDC Not implemented. */
  confirmedNotImplemented: number;
  /** NDC Implemented while supplier support is Unknown / not specified. */
  implementedUnknownSupport: number;
  /** Supplier support Supported or Inferred. */
  supportPositive: number;
}

export function summarize(features: Feature[]): Summary {
  const ndc = zero(NDC_ORDER);
  const support = zero(SUPPORT_ORDER);
  const review: Record<string, number> = {};
  let supportedNotFull = 0;
  let confirmedNotImplemented = 0;
  let implementedUnknownSupport = 0;
  let supportPositive = 0;
  for (const f of features) {
    ndc[f.ndc.kind]++;
    support[f.support.kind]++;
    if (f.review.raw) review[f.review.raw] = (review[f.review.raw] ?? 0) + 1;
    const pos = isSupportPositive(f.support.kind);
    if (pos) supportPositive++;
    if (pos && (f.ndc.kind === "partial" || f.ndc.kind === "not_implemented")) supportedNotFull++;
    if (f.support.kind === "supported" && f.ndc.kind === "not_implemented") confirmedNotImplemented++;
    if (f.ndc.kind === "implemented" && (f.support.kind === "unknown" || f.support.kind === "unspecified"))
      implementedUnknownSupport++;
  }
  const checks = features.length;
  return {
    checks,
    ndc,
    support,
    review,
    supportedGaps: features.filter((f) => f.review.kind === "gap").length,
    needsVerification: features.filter((f) => f.review.kind === "needs_verification").length,
    coverage: checks ? ndc.implemented / checks : 0,
    coverageInclPartial: checks ? (ndc.implemented + ndc.partial) / checks : 0,
    supportedNotFull,
    confirmedNotImplemented,
    implementedUnknownSupport,
    supportPositive,
  };
}

/**
 * Re-computes a workbook statistic from its label, mirroring the workbook formulas:
 *  - an NDC status label  → COUNTIF(NDC status, label)
 *  - "Supported gaps"     → COUNTIF(Review, "Gap")
 *  - a Review label       → COUNTIF(Review, label)
 *  - "Checks"/"Checks reviewed" → COUNTA(Feature)
 *  - "Suppliers"          → number of supplier tabs (workbook-level only)
 * Returns null when the label has no known computation (shown as "not reconciled").
 */
export function computeForLabel(label: string, features: Feature[], supplierCount?: number): number | null {
  const l = norm(label);
  if (l === "suppliers" && supplierCount !== undefined) return supplierCount;
  if (l === "checks" || l === "checks reviewed" || l === "features") return features.length;
  if (l === "supported gaps" || l === "supported gap") return features.filter((f) => norm(f.review.raw) === "gap").length;
  const ndcMatch = features.some((f) => norm(f.ndc.raw) === l);
  const ndcLabels = ["implemented", "partial", "not implemented", "unsupported", "unknown"];
  if (ndcMatch || ndcLabels.includes(l)) return features.filter((f) => norm(f.ndc.raw) === l).length;
  const reviewMatch = features.some((f) => norm(f.review.raw) === l) || l === "needs verification";
  if (reviewMatch) return features.filter((f) => norm(f.review.raw) === l).length;
  return null;
}

export interface ReconRow {
  scope: string;
  label: string;
  reported: string;
  reportedNumeric: number | null;
  computed: number | null;
  status: "match" | "mismatch" | "not_reconciled";
  cell: string | null;
  sheet: string;
}

function reconStat(scope: string, sheet: string, stat: Stat, computed: number | null): ReconRow {
  let status: ReconRow["status"] = "not_reconciled";
  if (computed !== null && stat.numeric !== null) status = computed === stat.numeric ? "match" : "mismatch";
  // A spreadsheet error (#REF!, …) where the app can compute a number is a real disagreement.
  else if (computed !== null && isFormulaError(stat.value)) status = "mismatch";
  return {
    scope,
    label: stat.label,
    reported: stat.value,
    reportedNumeric: stat.numeric,
    computed,
    status,
    cell: stat.cell,
    sheet,
  };
}

/** Compares every number written in the workbook with the value the app computes from the rows. */
export function reconcile(ds: Dataset): ReconRow[] {
  const out: ReconRow[] = [];
  const bySupplier = groupBySupplier(ds.features);
  if (ds.overview) {
    for (const k of ds.overview.kpis) {
      out.push(reconStat("Workbook totals", ds.overview.sheetTitle, k, computeForLabel(k.label, ds.features, ds.suppliers.length)));
    }
    for (const row of ds.overview.table.rows) {
      const sup = ds.suppliers.find((s) => norm(s.sheetTitle) === norm(row.supplier));
      for (const [label, value] of Object.entries(row.values)) {
        const numeric = Number.isFinite(Number(value.replace(/,/g, ""))) && value !== "" ? Number(value.replace(/,/g, "")) : null;
        const computed = sup ? computeForLabel(label, bySupplier.get(sup.id) ?? []) : null;
        out.push(
          reconStat(`Overview · ${row.supplier}`, ds.overview.sheetTitle, { label, value, numeric, cell: `row ${row.row}` }, computed),
        );
      }
    }
  }
  for (const s of ds.suppliers) {
    for (const st of s.reportedStats) {
      out.push(reconStat(`Tab · ${s.sheetTitle}`, s.sheetTitle, st, computeForLabel(st.label, bySupplier.get(s.id) ?? [])));
    }
  }
  return out;
}

/** Suppliers listed on the overview but missing a tab, and tabs missing from the overview. */
export function overviewCoverage(ds: Dataset): { missingTabs: string[]; notInOverview: string[] } {
  if (!ds.overview) return { missingTabs: [], notInOverview: [] };
  const tabs = new Set(ds.suppliers.map((s) => norm(s.sheetTitle)));
  const listed = new Set(ds.overview.table.rows.map((r) => norm(r.supplier)));
  return {
    missingTabs: ds.overview.table.rows.filter((r) => !tabs.has(norm(r.supplier))).map((r) => r.supplier),
    notInOverview: ds.suppliers.filter((s) => !listed.has(norm(s.sheetTitle))).map((s) => s.sheetTitle),
  };
}

export function groupBySupplier(features: Feature[]): Map<string, Feature[]> {
  const m = new Map<string, Feature[]>();
  for (const f of features) {
    const arr = m.get(f.supplierId);
    if (arr) arr.push(f);
    else m.set(f.supplierId, [f]);
  }
  return m;
}

/** Ordered union of areas across all suppliers (first-seen order). */
export function orderedAreas(suppliers: Supplier[]): string[] {
  const out: string[] = [];
  for (const s of suppliers) for (const a of s.areas) if (!out.includes(a)) out.push(a);
  return out;
}

export interface FeatureRowKey {
  key: string;
  area: string;
  name: string;
}

/** Unique features across suppliers keyed by area+feature, in first-seen order. */
export function uniqueFeatures(features: Feature[]): FeatureRowKey[] {
  const seen = new Map<string, FeatureRowKey>();
  for (const f of features) if (!seen.has(f.key)) seen.set(f.key, { key: f.key, area: f.area, name: f.name });
  return [...seen.values()];
}

export function pct(n: number, digits = 0): string {
  return `${(n * 100).toFixed(digits)}%`;
}
