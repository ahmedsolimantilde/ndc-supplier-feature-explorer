/**
 * Excel reports built from the dataset. Pure functions (no DOM), shared by the web app's Export page
 * and the local `npm run report` script.
 *
 * Every number is computed from the workbook rows at export time with the same rules as the rest of
 * the app; nothing is estimated. Workbook-rule figures and app-derived figures are labelled.
 */
import { APP_NAME, COPYRIGHT_NOTICE } from "@/lib/brand";
import { computeForLabel, groupBySupplier, summarize, uniqueFeatures, type Summary } from "@/lib/domain/metrics";
import type { Dataset, Feature, NdcKind, Supplier, SupportKind } from "@/lib/domain/schema";
import { NDC_LABEL, NDC_ORDER, norm, SUPPORT_LABEL, SUPPORT_ORDER } from "@/lib/domain/status";
import { sheetNames, type Cell, type Row, type SheetSpec, type WorkbookSpec } from "./xlsx";

/* ------------------------------------------------------------------------------------ selection */

export interface Selection {
  suppliers: Supplier[];
  features: Feature[];
  /** True when every supplier in the workbook is included. */
  all: boolean;
  label: string;
  /** Short, file-name-safe description of the selection. */
  fileTag: string;
}

export function makeSelection(ds: Dataset, ids?: string[] | null): Selection {
  const wanted = ids?.length ? new Set(ids) : null;
  const suppliers = wanted ? ds.suppliers.filter((s) => wanted.has(s.id)) : ds.suppliers;
  const included = new Set(suppliers.map((s) => s.id));
  const features = ds.features.filter((f) => included.has(f.supplierId));
  const all = suppliers.length === ds.suppliers.length;
  const label = all
    ? `All suppliers (${suppliers.length})`
    : suppliers.length === 1
      ? suppliers[0].name
      : `${suppliers.length} suppliers: ${suppliers.map((s) => s.name).join(", ")}`;
  const fileTag = all ? "all-suppliers" : suppliers.length === 1 ? suppliers[0].id : `${suppliers.length}-suppliers`;
  return { suppliers, features, all, label, fileTag };
}

export type ReportKind = "items-to-update" | "all-data" | "statistics";

export function exportFileName(kind: ReportKind, sel: Selection, now = new Date()): string {
  return `ndc-${kind}-${sel.fileTag}-${now.toISOString().slice(0, 10)}.xlsx`;
}

/* ----------------------------------------------------------------------------- items to update */

export interface UpdateCriteria {
  /** Supplier support is Unknown or blank. */
  support: boolean;
  /** NDC status is Unknown or blank. */
  ndc: boolean;
  /** Review is "Needs verification". */
  verification: boolean;
  /** Supplier support is Inferred (not confirmed). */
  inferred: boolean;
}

export const DEFAULT_UPDATE_CRITERIA: UpdateCriteria = { support: true, ndc: true, verification: true, inferred: false };

const isUnknownSupport = (k: SupportKind) => k === "unknown" || k === "unspecified";
const isUnknownNdc = (k: NdcKind) => k === "unknown" || k === "unspecified";

/** Why a check needs updating under the given criteria (empty = it does not). */
export function updateReasons(f: Feature, c: UpdateCriteria = DEFAULT_UPDATE_CRITERIA): string[] {
  const out: string[] = [];
  if (c.support && isUnknownSupport(f.support.kind)) out.push(f.support.kind === "unknown" ? `Supplier support is ${f.support.raw}` : "Supplier support is blank");
  if (c.inferred && f.support.kind === "inferred") out.push(`Supplier support is ${f.support.raw} (not confirmed)`);
  if (c.ndc && isUnknownNdc(f.ndc.kind)) out.push(f.ndc.kind === "unknown" ? `NDC status is ${f.ndc.raw}` : "NDC status is blank");
  if (c.verification && f.review.kind === "needs_verification") out.push(`Review: ${f.review.raw}`);
  return out;
}

export function itemsToUpdate(features: Feature[], c: UpdateCriteria = DEFAULT_UPDATE_CRITERIA): { feature: Feature; reasons: string[] }[] {
  const out: { feature: Feature; reasons: string[] }[] = [];
  for (const f of features) {
    const reasons = updateReasons(f, c);
    if (reasons.length) out.push({ feature: f, reasons });
  }
  return out;
}

export function criteriaText(c: UpdateCriteria): string[] {
  const out: string[] = [];
  if (c.support) out.push("supplier support is Unknown or blank");
  if (c.inferred) out.push("supplier support is Inferred (not confirmed)");
  if (c.ndc) out.push("NDC status is Unknown or blank");
  if (c.verification) out.push("the Review column says Needs verification");
  return out;
}

/* ------------------------------------------------------------------------------------- helpers */

const utc = (iso: string | Date) => {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return Number.isNaN(d.getTime()) ? String(iso) : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};
const ratio = (n: number, d: number): number | null => (d ? n / d : null);
const pctCell = (v: number | null, bold = false): Cell => ({ v, style: bold ? "percentBold" : "percent" });
const h = (v: string): Cell => ({ v, style: "header" });
const b = (v: string | number | null): Cell => ({ v, style: typeof v === "number" ? "integerBold" : "bold" });
const title = (v: string): Cell => ({ v, style: "title" });
const sub = (v: string): Cell => ({ v, style: "subtitle" });
const note = (v: string): Cell => ({ v, style: "note" });

/** Distinct non-blank raw values of a column across the whole workbook, in status order. */
function distinctValues(features: Feature[], pick: (f: Feature) => { raw: string; kind: string }, order: string[]): string[] {
  const seen = new Map<string, string>();
  for (const f of features) {
    const { raw, kind } = pick(f);
    const r = raw.trim();
    if (r && !seen.has(norm(r))) seen.set(norm(r), `${String(order.indexOf(kind)).padStart(2, "0")}|${r}`);
  }
  return [...seen.values()].sort().map((s) => s.slice(s.indexOf("|") + 1));
}

function aboutSheet(ds: Dataset, sel: Selection, heading: string, now: Date, body: Row[]): SheetSpec {
  return {
    name: "About",
    widths: [30, 100],
    rows: [
      [title(heading)],
      [sub(`${COPYRIGHT_NOTICE} Generated by the ${APP_NAME}.`)],
      [],
      [b("Generated"), utc(now)],
      [b("Data read from the workbook"), utc(ds.fetchedAt)],
      [b("Source"), ds.source],
      [b("Workbook"), { v: ds.spreadsheetTitle ?? "Open the Google Sheet", link: ds.spreadsheetUrl }],
      [b("Data version"), ds.version],
      [b("Suppliers included"), { v: sel.label, style: "wrap" }],
      [b("Checks included"), sel.features.length],
      [],
      ...body,
      [],
      [note("This file is a snapshot. It is not linked to the Google Sheet: editing it does not change the workbook, and its numbers do not update.")],
    ],
  };
}

/* ---------------------------------------------------------------------- report: items to update */

export function itemsToUpdateWorkbook(ds: Dataset, sel: Selection, c: UpdateCriteria = DEFAULT_UPDATE_CRITERIA, now = new Date()): WorkbookSpec {
  const items = itemsToUpdate(sel.features, c);
  const bySupplier = new Map<string, { feature: Feature; reasons: string[] }[]>();
  for (const it of items) {
    const arr = bySupplier.get(it.feature.supplierId);
    if (arr) arr.push(it);
    else bySupplier.set(it.feature.supplierId, [it]);
  }
  const checksBySupplier = groupBySupplier(sel.features);
  const withItems = sel.suppliers.filter((s) => bySupplier.has(s.id));
  const names = sheetNames(["About", "Summary", ...withItems.map((s) => s.name)]);
  const sheetOf = new Map(withItems.map((s, i) => [s.id, names[i + 2]]));

  // Values offered in the fill-in dropdowns come from the workbook itself.
  const supportValues = distinctValues(ds.features, (f) => f.support, SUPPORT_ORDER);
  const ndcValues = distinctValues(ds.features, (f) => f.ndc, NDC_ORDER);
  const criteria = criteriaText(c);

  const inputHeaders = ["New supplier support", "New NDC status", "Evidence / source", "Updated by", "Date updated"];
  const example = [
    supportValues.find((v) => norm(v) === "supported") ?? supportValues[0] ?? "",
    ndcValues.find((v) => norm(v) === "implemented") ?? ndcValues[0] ?? "",
    "Supplier API documentation, section and version",
    "Your name",
    now.toISOString().slice(0, 10),
  ];

  const about = aboutSheet(ds, sel, "Items to update – NDC Supplier Feature Coverage", now, [
    [b("What is listed"), { v: `Every check where ${criteria.join(", or ")}.`, style: "wrap" }],
    [b("Items to update"), items.length],
    [b("Suppliers with items"), `${withItems.length} of ${sel.suppliers.length}`],
    [b("Layout"), { v: "The Summary sheet has one row per supplier. Each supplier with items has its own sheet.", style: "wrap" }],
    [],
    [b("How to fill it in")],
    [{ v: "Fill in the yellow columns on each supplier sheet, then copy confirmed values into the Google Sheet. Dropdowns offer the values the workbook already uses.", style: "wrap" }],
    [],
    inputHeaders.map((x) => ({ v: x, style: "inputHeader" as const })),
    example.map((x) => ({ v: x, style: "input" as const })),
    [note("Example row only, showing the expected format.")],
  ]);
  about.widths = [30, 100, 34, 16, 14];

  // Summary
  const sumHeader = ["Supplier", "Checks", "Items to update", "% of checks"];
  if (c.support) sumHeader.push("Supplier support unknown or blank");
  if (c.inferred) sumHeader.push("Supplier support inferred");
  if (c.ndc) sumHeader.push("NDC status unknown or blank");
  if (c.verification) sumHeader.push("Needs verification");
  sumHeader.push("Sheet in this file");
  const countBy = (list: Feature[]) => ({
    support: list.filter((f) => isUnknownSupport(f.support.kind)).length,
    inferred: list.filter((f) => f.support.kind === "inferred").length,
    ndc: list.filter((f) => isUnknownNdc(f.ndc.kind)).length,
    verification: list.filter((f) => f.review.kind === "needs_verification").length,
  });
  const sumRow = (label: Cell | string, checks: number, n: number, k: ReturnType<typeof countBy>, sheet: Cell | string, bold = false): Row => {
    const num = (v: number) => (bold ? b(v) : v);
    const r: Row = [label, num(checks), num(n), pctCell(ratio(n, checks), bold)];
    if (c.support) r.push(num(k.support));
    if (c.inferred) r.push(num(k.inferred));
    if (c.ndc) r.push(num(k.ndc));
    if (c.verification) r.push(num(k.verification));
    r.push(sheet);
    return r;
  };
  const summaryRows: Row[] = [
    [title("Items to update by supplier")],
    [sub(`Listed when ${criteria.join(", or ")}. A check can match more than one reason, so the reason columns can add up to more than the items.`)],
    [],
    sumHeader.map(h),
  ];
  for (const s of sel.suppliers) {
    const list = checksBySupplier.get(s.id) ?? [];
    const its = bySupplier.get(s.id) ?? [];
    const sheet = sheetOf.get(s.id);
    summaryRows.push(sumRow(s.name, list.length, its.length, countBy(its.map((x) => x.feature)), sheet ? { v: sheet, link: `#${sheet}` } : "Nothing to update"));
  }
  const lastSupplierRow = summaryRows.length;
  summaryRows.push(sumRow(b("Total"), sel.features.length, items.length, countBy(items.map((x) => x.feature)), "", true));

  // One sheet per supplier
  const header = ["#", "Category", "Feature", "Supplier support", "NDC status", "Review", "Details", "What needs updating", "Sheet row", "Source"];
  const supplierSheets: SheetSpec[] = withItems.map((s) => {
    const its = bySupplier.get(s.id)!;
    const checks = checksBySupplier.get(s.id)?.length ?? 0;
    const rows: Row[] = [
      [title(`${s.name} – items to update`)],
      [sub(`${its.length} of ${checks} checks need information. Fill in the yellow columns.`)],
      [{ v: `Open the "${s.sheetTitle}" worksheet`, link: s.sourceUrl }, "", "", "", "", "", "", "", "", "", { v: "← back to Summary", link: `#${names[1]}` }],
      [],
      [...header.map(h), ...inputHeaders.map((x) => ({ v: x, style: "inputHeader" as const }))],
    ];
    its.forEach(({ feature: f, reasons }, i) => {
      rows.push([
        i + 1,
        f.area,
        f.name,
        f.support.raw || SUPPORT_LABEL[f.support.kind],
        f.ndc.raw || NDC_LABEL[f.ndc.kind],
        f.review.raw,
        { v: f.details, style: "wrap" },
        { v: reasons.join("; "), style: "wrap" },
        f.row,
        { v: "Open row", link: f.sourceUrl },
        ...inputHeaders.map(() => ({ v: null, style: "input" as const })),
      ]);
    });
    const first = 6;
    const last = rows.length;
    return {
      name: sheetOf.get(s.id)!,
      rows,
      widths: [5, 16, 34, 15, 15, 18, 46, 34, 9, 10, 18, 18, 32, 16, 14],
      freezeRows: 5,
      freezeCols: 3,
      filterHeaderRow: 5,
      validations: [
        { col: 10, fromRow: first, toRow: last, values: supportValues },
        { col: 11, fromRow: first, toRow: last, values: ndcValues },
      ],
    };
  });

  return {
    title: `Items to update – ${sel.label}`,
    sheets: [
      about,
      { name: names[1], rows: summaryRows, freezeRows: 4, freezeCols: 1, filterHeaderRow: 4, filterLastRow: lastSupplierRow, widths: [26, 9, 12, 11, 18, 18, 18, 18, 26] },
      ...supplierSheets,
    ],
  };
}

/* ------------------------------------------------------------------------------ report: all data */

export function allDataWorkbook(ds: Dataset, sel: Selection, opts: { perSupplier: boolean } = { perSupplier: true }, now = new Date()): WorkbookSpec {
  const extraKeys = [...new Set(sel.features.flatMap((f) => Object.keys(f.extra)))];
  const header = (withSupplier: boolean) => [
    ...(withSupplier ? ["Supplier"] : []),
    "Category",
    "Feature",
    "Supplier support",
    "NDC status",
    "Review",
    "Details",
    ...extraKeys,
    "Support category",
    "NDC category",
    "Worksheet",
    "Row",
    "Source",
  ];
  const row = (f: Feature, withSupplier: boolean): Row => [
    ...(withSupplier ? [f.supplierName] : []),
    f.area,
    f.name,
    f.support.raw,
    f.ndc.raw,
    f.review.raw,
    f.details,
    ...extraKeys.map((k) => f.extra[k] ?? ""),
    SUPPORT_LABEL[f.support.kind],
    NDC_LABEL[f.ndc.kind],
    f.sheetTitle,
    f.row,
    { v: "Open row", link: f.sourceUrl },
  ];
  const widthsFor = (withSupplier: boolean) => [
    ...(withSupplier ? [22] : []),
    16,
    36,
    15,
    15,
    18,
    60,
    ...extraKeys.map(() => 20),
    15,
    15,
    18,
    7,
    10,
  ];

  const byS = groupBySupplier(sel.features);
  const fixed = ["About", "All checks", "Suppliers", ...(ds.overview && sel.all ? ["Workbook overview"] : [])];
  const names = sheetNames([...fixed, ...(opts.perSupplier ? sel.suppliers.map((s) => s.name) : [])]);

  const about = aboutSheet(ds, sel, "All data – NDC Supplier Feature Coverage", now, [
    [b("Contents"), { v: `"All checks" has every row of the selected supplier tabs with the values exactly as written in the workbook.${opts.perSupplier ? " Each supplier also has its own sheet." : ""}`, style: "wrap" }],
    [b("Categories"), { v: 'Support category and NDC category group the raw values; "Not specified" means the cell is blank.', style: "wrap" }],
  ]);

  const sheets: SheetSpec[] = [
    about,
    {
      name: names[1],
      rows: [header(true).map(h), ...sel.features.map((f) => row(f, true))],
      widths: widthsFor(true),
      freezeRows: 1,
      freezeCols: 3,
      filterHeaderRow: 1,
    },
    {
      name: names[2],
      rows: [
        ["Supplier", "Worksheet", "Checks", "Categories", "Implemented", "Implementation coverage", "Notes on the tab", "Source"].map(h),
        ...sel.suppliers.map((s) => {
          const list = byS.get(s.id) ?? [];
          const impl = list.filter((f) => f.ndc.kind === "implemented").length;
          return [s.name, s.sheetTitle, list.length, s.areas.length, impl, pctCell(ratio(impl, list.length)), { v: s.notes.map((n) => n.text).join("\n"), style: "wrap" as const }, { v: "Open tab", link: s.sourceUrl }];
        }),
      ],
      widths: [24, 22, 9, 11, 13, 14, 60, 10],
      freezeRows: 1,
      filterHeaderRow: 1,
    },
  ];

  if (ds.overview && sel.all) {
    const o = ds.overview;
    const rows: Row[] = [[title(o.title ?? "Workbook overview")], [sub(`Copied from the "${o.sheetTitle}" tab (official workbook figures).`)], [], [h("Figure"), h("Value")]];
    for (const k of o.kpis) rows.push([k.label, k.numeric ?? k.value]);
    if (o.table.rows.length) {
      rows.push([], o.table.headers.map(h));
      for (const r of o.table.rows) rows.push(o.table.headers.map((hd, i) => (i === 0 ? r.supplier : numOrText(r.values[hd] ?? ""))));
    }
    if (o.definitions.length) {
      rows.push([], [h("Term"), h("Definition")]);
      for (const d of o.definitions) rows.push([d.term, { v: d.definition, style: "wrap" }]);
    }
    sheets.push({ name: names[3], rows, widths: [28, 60, 14, 14, 14, 14, 14, 14] });
  }

  if (opts.perSupplier) {
    sel.suppliers.forEach((s, i) => {
      const list = byS.get(s.id) ?? [];
      sheets.push({
        name: names[fixed.length + i],
        rows: [header(false).map(h), ...list.map((f) => row(f, false))],
        widths: widthsFor(false),
        freezeRows: 1,
        freezeCols: 2,
        filterHeaderRow: 1,
      });
    });
  }
  return { title: `All data – ${sel.label}`, sheets };
}

function numOrText(v: string): string | number {
  const n = Number(v.replace(/,/g, ""));
  return v.trim() !== "" && Number.isFinite(n) ? n : v;
}

/* ---------------------------------------------------------------------------- report: statistics */

const DEF = {
  checks: "Number of feature rows (checks) on the included supplier tabs.",
  ndc: (label: string) => `NDC status column is "${label}". Same rule as the workbook's COUNTIF formulas.`,
  ndcBlank: "NDC status cell is blank.",
  support: (label: string) => `Supplier support column is "${label}".`,
  supportBlank: "Supplier support cell is blank.",
  review: (label: string) => `Review column is "${label}".`,
  gaps: 'Review column is "Gap" (workbook rule for supported gaps).',
  verification: 'Review column is "Needs verification" (workbook rule).',
  coverage: "Implemented ÷ checks.",
  coveragePartial: "(Implemented + Partial) ÷ checks.",
  capability: "Checks where supplier support is Supported or Inferred ÷ checks.",
  supportedNotFull: "Supplier support is Supported or Inferred, but NDC status is Partial or Not implemented.",
  confirmedNotImplemented: "Supplier support is Supported (confirmed), but NDC status is Not implemented.",
  implementedUnknownSupport: "NDC status is Implemented while supplier support is Unknown or blank.",
  itemsToUpdate: "Supplier support or NDC status is Unknown or blank, or Review says Needs verification.",
  rank: "Position among all suppliers in the workbook by implementation coverage (1 = highest; ties share a rank).",
};

interface Stats {
  s: Summary;
  ndcUnknownOrBlank: number;
  supportUnknownOrBlank: number;
  capability: number | null;
  toUpdate: number;
}

function stats(features: Feature[]): Stats {
  const s = summarize(features);
  return {
    s,
    ndcUnknownOrBlank: s.ndc.unknown + s.ndc.unspecified,
    supportUnknownOrBlank: s.support.unknown + s.support.unspecified,
    capability: ratio(s.supportPositive, s.checks),
    toUpdate: itemsToUpdate(features).length,
  };
}

/** Standard competition ranking (1, 2, 2, 4) of values, highest first. */
function ranks(values: Map<string, number>): Map<string, number> {
  const sorted = [...values.entries()].sort((a, b) => b[1] - a[1]);
  const out = new Map<string, number>();
  sorted.forEach(([id, v], i) => out.set(id, i > 0 && v === sorted[i - 1][1] ? out.get(sorted[i - 1][0])! : i + 1));
  return out;
}

export function statisticsWorkbook(ds: Dataset, sel: Selection, now = new Date()): WorkbookSpec {
  const byAll = groupBySupplier(ds.features);
  const bySel = groupBySupplier(sel.features);
  const total = stats(sel.features);
  const everyone = stats(ds.features);
  const multi = sel.suppliers.length > 1;
  const areas = [...new Set(sel.features.map((f) => f.area))];
  const reviewValues = Object.entries(total.s.review).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const showNdc = NDC_ORDER.filter((k) => total.s.ndc[k] > 0 || ["implemented", "partial", "not_implemented", "unknown"].includes(k));
  const showSupport = SUPPORT_ORDER.filter((k) => total.s.support[k] > 0 || ["supported", "inferred", "unsupported", "unknown"].includes(k));
  const coverageRank = ranks(new Map(ds.suppliers.map((s) => [s.id, summarize(byAll.get(s.id) ?? []).coverage])));

  const sheetList = [
    "About",
    "Summary",
    "By supplier",
    "By category",
    "Coverage matrix",
    "To-update matrix",
    "Support vs NDC",
    "Feature coverage",
    "Review flags",
    ...(multi ? ["Rankings"] : []),
    "Definitions",
  ];
  const names = sheetNames(sheetList);

  const about = aboutSheet(ds, sel, "Statistics – NDC Supplier Feature Coverage", now, [
    [b("How figures are made"), { v: 'All figures are counted from the workbook rows when this file was generated. "Workbook rule" figures follow the workbook\'s own formulas; "Derived" figures are defined by this app (see Definitions).', style: "wrap" }],
    [b("Sheets")],
    ...names.slice(1).map((n): Row => [{ v: n, link: `#${n}` }]),
  ]);

  /* Summary */
  const sumRows: Row[] = [[title(`Summary – ${sel.label}`)], [sub(`${sel.features.length} checks across ${sel.suppliers.length} supplier${sel.suppliers.length === 1 ? "" : "s"}.`)], [], ["Metric", "Value", "Share of checks", "Basis", "Definition"].map(h)];
  const share = (n: number) => pctCell(ratio(n, total.s.checks));
  const metric = (label: string, n: number, basis: string, def: string, withShare = true): Row => [label, n, withShare ? share(n) : null, basis, { v: def, style: "wrap" }];
  sumRows.push(metric("Suppliers", sel.suppliers.length, "Count", "Supplier tabs included in this report.", false));
  sumRows.push(metric("Checks", total.s.checks, "Count", DEF.checks, false));
  for (const k of showNdc) sumRows.push(metric(`NDC status: ${NDC_LABEL[k]}`, total.s.ndc[k], "Workbook rule", k === "unspecified" ? DEF.ndcBlank : DEF.ndc(NDC_LABEL[k])));
  for (const k of showSupport) sumRows.push(metric(`Supplier support: ${SUPPORT_LABEL[k]}`, total.s.support[k], "Workbook value", k === "unspecified" ? DEF.supportBlank : DEF.support(SUPPORT_LABEL[k])));
  sumRows.push(metric("Supported gaps", total.s.supportedGaps, "Workbook rule", DEF.gaps));
  sumRows.push(metric("Needs verification", total.s.needsVerification, "Workbook rule", DEF.verification));
  for (const r of reviewValues.filter((r) => !["gap", "needs verification"].includes(norm(r)))) sumRows.push(metric(`Review: ${r}`, total.s.review[r], "Workbook value", DEF.review(r)));
  sumRows.push(["Implementation coverage", pctCell(total.s.checks ? total.s.coverage : null), null, "Derived", { v: DEF.coverage, style: "wrap" }]);
  sumRows.push(["Coverage incl. partial", pctCell(total.s.checks ? total.s.coverageInclPartial : null), null, "Derived", { v: DEF.coveragePartial, style: "wrap" }]);
  sumRows.push(["Supplier capability", pctCell(total.capability), null, "Derived", { v: DEF.capability, style: "wrap" }]);
  sumRows.push(metric("Supported, not fully implemented", total.s.supportedNotFull, "Derived", DEF.supportedNotFull));
  sumRows.push(metric("Confirmed support, not implemented", total.s.confirmedNotImplemented, "Derived", DEF.confirmedNotImplemented));
  sumRows.push(metric("Implemented, support unknown", total.s.implementedUnknownSupport, "Derived", DEF.implementedUnknownSupport));
  sumRows.push(metric("Items to update", total.toUpdate, "Derived", DEF.itemsToUpdate));

  if (!sel.all) {
    sumRows.push([], [title("Selection compared with all suppliers")], ["Metric", "This selection", "All suppliers", "Difference (points)"].map(h));
    const cmp = (label: string, a: number | null, c: number | null): Row => [label, pctCell(a), pctCell(c), a !== null && c !== null ? { v: (a - c) * 100, style: "points" } : null];
    sumRows.push(cmp("Implementation coverage", ratio(total.s.ndc.implemented, total.s.checks), ratio(everyone.s.ndc.implemented, everyone.s.checks)));
    sumRows.push(cmp("Coverage incl. partial", ratio(total.s.ndc.implemented + total.s.ndc.partial, total.s.checks), ratio(everyone.s.ndc.implemented + everyone.s.ndc.partial, everyone.s.checks)));
    sumRows.push(cmp("Supplier capability", total.capability, everyone.capability));
    sumRows.push(cmp("Share of checks to update", ratio(total.toUpdate, total.s.checks), ratio(everyone.toUpdate, everyone.s.checks)));
    sumRows.push(cmp("Share supported gaps", ratio(total.s.supportedGaps, total.s.checks), ratio(everyone.s.supportedGaps, everyone.s.checks)));
    sumRows.push(cmp("Share needs verification", ratio(total.s.needsVerification, total.s.checks), ratio(everyone.s.needsVerification, everyone.s.checks)));
    sumRows.push([note("Difference = selection minus all suppliers, in percentage points (rounded in the cell format only).")]);
  } else if (ds.overview) {
    sumRows.push([], [title("Official workbook figures (Overview tab) checked against the rows")], ["Figure", "Workbook value", "Counted from rows", "Match"].map(h));
    for (const k of ds.overview.kpis) {
      const computed = computeForLabel(k.label, ds.features, ds.suppliers.length);
      sumRows.push([k.label, k.numeric ?? k.value, computed, computed === null || k.numeric === null ? "Not checked" : computed === k.numeric ? "Yes" : "No"]);
    }
  }

  /* By supplier */
  const supHeader = [
    "Supplier",
    "Checks",
    ...showNdc.map((k) => NDC_LABEL[k]),
    "Coverage",
    "Coverage incl. partial",
    ...showSupport.map((k) => `Support: ${SUPPORT_LABEL[k]}`),
    "Supplier capability",
    "Supported gaps",
    "Needs verification",
    "Items to update",
    `Coverage rank (of ${ds.suppliers.length})`,
  ];
  const supRow = (label: Cell | string, st: Stats, rank: number | null, bold = false): Row => {
    const n = (v: number) => (bold ? b(v) : v);
    return [
      label,
      n(st.s.checks),
      ...showNdc.map((k) => n(st.s.ndc[k])),
      pctCell(st.s.checks ? st.s.coverage : null, bold),
      pctCell(st.s.checks ? st.s.coverageInclPartial : null, bold),
      ...showSupport.map((k) => n(st.s.support[k])),
      pctCell(st.capability, bold),
      n(st.s.supportedGaps),
      n(st.s.needsVerification),
      n(st.toUpdate),
      rank,
    ];
  };
  const bySupplierRows: Row[] = [supHeader.map(h), ...sel.suppliers.map((s) => supRow(s.name, stats(bySel.get(s.id) ?? []), coverageRank.get(s.id) ?? null))];
  const supLast = bySupplierRows.length;
  bySupplierRows.push(supRow(b(sel.all ? "All suppliers" : "Selection total"), total, null, true));
  if (!sel.all) bySupplierRows.push(supRow(b("All suppliers (reference)"), everyone, null, true));

  /* By category */
  const catHeader = ["Category", "Checks", "Suppliers", ...showNdc.map((k) => NDC_LABEL[k]), "Coverage", "Coverage incl. partial", ...showSupport.map((k) => `Support: ${SUPPORT_LABEL[k]}`), "Supplier capability", "Supported gaps", "Needs verification", "Items to update"];
  const catRow = (label: Cell | string, list: Feature[], bold = false): Row => {
    const st = stats(list);
    const n = (v: number) => (bold ? b(v) : v);
    return [
      label,
      n(st.s.checks),
      n(new Set(list.map((f) => f.supplierId)).size),
      ...showNdc.map((k) => n(st.s.ndc[k])),
      pctCell(st.s.checks ? st.s.coverage : null, bold),
      pctCell(st.s.checks ? st.s.coverageInclPartial : null, bold),
      ...showSupport.map((k) => n(st.s.support[k])),
      pctCell(st.capability, bold),
      n(st.s.supportedGaps),
      n(st.s.needsVerification),
      n(st.toUpdate),
    ];
  };
  const byCategoryRows: Row[] = [catHeader.map(h), ...areas.map((a) => catRow(a, sel.features.filter((f) => f.area === a)))];
  const catLast = byCategoryRows.length;
  byCategoryRows.push(catRow(b("Total"), sel.features, true));

  /* Matrices */
  const matrix = (value: (list: Feature[]) => number | null, percent: boolean, heading: string, explain: string): Row[] => {
    const cell = (v: number | null, bold = false): Cell | number | null => (percent ? pctCell(v, bold) : v === null ? null : bold ? b(v) : v);
    const rows: Row[] = [[title(heading)], [sub(explain)], [], ["Supplier", ...areas, "All categories"].map(h)];
    for (const s of sel.suppliers) {
      const list = bySel.get(s.id) ?? [];
      rows.push([s.name, ...areas.map((a) => {
        const inArea = list.filter((f) => f.area === a);
        return cell(inArea.length ? value(inArea) : null);
      }), cell(list.length ? value(list) : null)]);
    }
    rows.push([b(sel.all ? "All suppliers" : "Selection"), ...areas.map((a) => cell(value(sel.features.filter((f) => f.area === a)), true)), cell(value(sel.features), true)]);
    return rows;
  };
  const coverageMatrix = matrix((l) => ratio(l.filter((f) => f.ndc.kind === "implemented").length, l.length), true, "Implementation coverage by supplier and category", "Implemented ÷ checks in each category. Blank = no checks in that category.");
  const updateMatrix = matrix((l) => itemsToUpdate(l).length, false, "Items to update by supplier and category", `Checks where ${criteriaText(DEFAULT_UPDATE_CRITERIA).join(", or ")}. Blank = no checks in that category.`);

  /* Support vs NDC */
  const svn: Row[] = [[title("Supplier support compared with NDC status")], [sub("Number of checks for each combination.")], [], ["Supplier support \\ NDC status", ...showNdc.map((k) => NDC_LABEL[k]), "Total"].map(h)];
  for (const sk of showSupport) {
    const list = sel.features.filter((f) => f.support.kind === sk);
    svn.push([SUPPORT_LABEL[sk], ...showNdc.map((nk) => list.filter((f) => f.ndc.kind === nk).length), b(list.length)]);
  }
  svn.push([b("Total"), ...showNdc.map((nk) => b(total.s.ndc[nk])), b(total.s.checks)]);

  /* Feature coverage */
  const fHeader = ["Category", "Feature", "Suppliers", "Implemented", "Partial", "Not implemented", "NDC unsupported", "NDC unknown or blank", "Coverage", "Supported", "Inferred", "Unsupported", "Support unknown or blank", "Supported gaps", "Needs verification", "Items to update"];
  const byKey = new Map<string, Feature[]>();
  for (const f of sel.features) {
    const arr = byKey.get(f.key);
    if (arr) arr.push(f);
    else byKey.set(f.key, [f]);
  }
  const featureRows: Row[] = [fHeader.map(h)];
  for (const fk of uniqueFeatures(sel.features)) {
    const list = byKey.get(fk.key) ?? [];
    const st = stats(list);
    featureRows.push([
      fk.area,
      fk.name,
      new Set(list.map((f) => f.supplierId)).size,
      st.s.ndc.implemented,
      st.s.ndc.partial,
      st.s.ndc.not_implemented,
      st.s.ndc.unsupported,
      st.ndcUnknownOrBlank,
      pctCell(st.s.checks ? st.s.coverage : null),
      st.s.support.supported,
      st.s.support.inferred,
      st.s.support.unsupported,
      st.supportUnknownOrBlank,
      st.s.supportedGaps,
      st.s.needsVerification,
      st.toUpdate,
    ]);
  }

  /* Review flags */
  const reviewRows: Row[] = [["Supplier", ...reviewValues, "Any review flag"].map(h)];
  for (const s of sel.suppliers) {
    const st = summarize(bySel.get(s.id) ?? []);
    reviewRows.push([s.name, ...reviewValues.map((r) => st.review[r] ?? 0), Object.values(st.review).reduce((a, x) => a + x, 0)]);
  }
  const reviewLast = reviewRows.length;
  reviewRows.push([b("Total"), ...reviewValues.map((r) => b(total.s.review[r] ?? 0)), b(Object.values(total.s.review).reduce((a, x) => a + x, 0))]);
  if (!reviewValues.length) reviewRows.push([note("No review flags in this selection.")]);

  /* Rankings */
  const rankingRows: Row[] = [];
  if (multi) {
    const perSup = sel.suppliers.map((s) => ({ s, st: stats(bySel.get(s.id) ?? []) }));
    const block = (heading: string, cols: string[], metricOf: (x: (typeof perSup)[number]) => number, cells: (x: (typeof perSup)[number]) => (Cell | number | string | null)[]) => {
      rankingRows.push([title(heading)], ["Rank", "Supplier", ...cols].map(h));
      const r = ranks(new Map(perSup.map((x) => [x.s.id, metricOf(x)])));
      for (const x of [...perSup].sort((a, c) => r.get(a.s.id)! - r.get(c.s.id)! || a.s.name.localeCompare(c.s.name))) rankingRows.push([r.get(x.s.id)!, x.s.name, ...cells(x)]);
      rankingRows.push([]);
    };
    block("Highest implementation coverage", ["Coverage", "Implemented", "Checks"], (x) => x.st.s.coverage, (x) => [pctCell(x.st.s.checks ? x.st.s.coverage : null), x.st.s.ndc.implemented, x.st.s.checks]);
    block("Highest supplier capability", ["Supplier capability", "Supported + inferred", "Checks"], (x) => x.st.capability ?? 0, (x) => [pctCell(x.st.capability), x.st.s.supportPositive, x.st.s.checks]);
    block("Most items to update", ["Items to update", "% of checks"], (x) => x.st.toUpdate, (x) => [x.st.toUpdate, pctCell(ratio(x.st.toUpdate, x.st.s.checks))]);
    block("Most supported gaps", ["Supported gaps"], (x) => x.st.s.supportedGaps, (x) => [x.st.s.supportedGaps]);
    block("Most checks needing verification", ["Needs verification"], (x) => x.st.s.needsVerification, (x) => [x.st.s.needsVerification]);
    rankingRows.push([note("Ties share a rank. Rankings compare only the suppliers in this report.")]);
  }

  /* Definitions */
  const defRows: Row[] = [["Term", "Definition", "Basis"].map(h)];
  const defs: [string, string, string][] = [
    ["Checks", DEF.checks, "Count"],
    ["Implementation coverage", DEF.coverage, "Derived"],
    ["Coverage incl. partial", DEF.coveragePartial, "Derived"],
    ["Supplier capability", DEF.capability, "Derived"],
    ["Supported gaps", DEF.gaps, "Workbook rule"],
    ["Needs verification", DEF.verification, "Workbook rule"],
    ["Supported, not fully implemented", DEF.supportedNotFull, "Derived"],
    ["Confirmed support, not implemented", DEF.confirmedNotImplemented, "Derived"],
    ["Implemented, support unknown", DEF.implementedUnknownSupport, "Derived"],
    ["Items to update", DEF.itemsToUpdate, "Derived"],
    ["Coverage rank", DEF.rank, "Derived"],
    ["Not specified / blank", "The cell is empty in the workbook. Counted separately from an explicit Unknown.", "Workbook value"],
  ];
  for (const [t, d, basis] of defs) defRows.push([t, { v: d, style: "wrap" }, basis]);
  if (ds.overview?.definitions.length) {
    defRows.push([], [h("Workbook term"), h("Workbook definition"), h("Where")]);
    for (const d of ds.overview.definitions) defRows.push([d.term, { v: d.definition, style: "wrap" }, `${ds.overview.sheetTitle} tab, row ${d.row}`]);
  }

  const sheets: SheetSpec[] = [
    about,
    { name: names[1], rows: sumRows, widths: [36, 14, 14, 16, 70], freezeRows: 4 },
    { name: names[2], rows: bySupplierRows, freezeRows: 1, freezeCols: 1, filterHeaderRow: 1, filterLastRow: supLast, widths: [26, ...supHeader.slice(1).map(() => 13)] },
    { name: names[3], rows: byCategoryRows, freezeRows: 1, freezeCols: 1, filterHeaderRow: 1, filterLastRow: catLast, widths: [24, ...catHeader.slice(1).map(() => 13)] },
    { name: names[4], rows: coverageMatrix, freezeRows: 4, freezeCols: 1, widths: [26, ...areas.map(() => 14), 14] },
    { name: names[5], rows: updateMatrix, freezeRows: 4, freezeCols: 1, widths: [26, ...areas.map(() => 14), 14] },
    { name: names[6], rows: svn, widths: [30, ...showNdc.map(() => 15), 10] },
    { name: names[7], rows: featureRows, freezeRows: 1, freezeCols: 2, filterHeaderRow: 1, widths: [18, 40, ...fHeader.slice(2).map(() => 12)] },
    { name: names[8], rows: reviewRows, freezeRows: 1, freezeCols: 1, filterHeaderRow: 1, filterLastRow: reviewLast, widths: [26, ...reviewValues.map(() => 16), 14] },
    ...(multi ? [{ name: names[9], rows: rankingRows, widths: [8, 26, 18, 18, 12] }] : []),
    { name: names[names.length - 1], rows: defRows, widths: [32, 90, 26] },
  ];
  return { title: `Statistics – ${sel.label}`, sheets };
}
