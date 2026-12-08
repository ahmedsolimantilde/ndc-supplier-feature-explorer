/**
 * Synthetic workbook used by unit tests, e2e tests and `SHEETS_SOURCE=fixture`.
 *
 * It mirrors the *layout* of the real "NDC Supplier Feature Coverage" workbook (an Overview tab with
 * KPI and per-supplier tables, then one tab per supplier with a stats block and an
 * Area | Feature | Supplier support | NDC status | Review | Details table) but every supplier,
 * feature and value here is invented. No real supplier data is stored in this repository.
 */
import type { RawSheet, RawWorkbook } from "../../src/lib/domain/schema";

export const FIXTURE_SPREADSHEET_ID = "fixture-spreadsheet";

const SUPPORT: Record<string, string> = { S: "Supported", I: "Inferred", U: "Unsupported", "?": "Unknown" };
const NDC: Record<string, string> = { Y: "Implemented", P: "Partial", N: "Not implemented", "?": "Unknown" };
const REVIEW: Record<string, string> = { G: "Gap", V: "Needs verification", L: "Limited coverage", E: "Legacy entry", D: "Discrepancy" };

export const CATALOG: [area: string, feature: string][] = [
  ["Shopping", "Air shopping"],
  ["Shopping", "Offer price"],
  ["Shopping", "Fare families"],
  ["Booking", "Order create"],
  ["Booking", "Hold booking"],
  ["Booking", "Instant ticketing"],
  ["Servicing", "Order retrieve"],
  ["Servicing", "Voluntary cancellation"],
  ["Servicing", "Name change"],
  ["Ancillaries", "Seat selection"],
  ["Ancillaries", "Extra baggage"],
  ["Ancillaries", "Meals"],
];

export interface FixtureSupplier {
  /** Tab name (also the supplier identifier). */
  tab: string;
  /** Title written in the tab's name cell. */
  name?: string;
  note?: string;
  /** One code per CATALOG entry: <support><ndc>[:<review>], e.g. "SY", "IN:G". */
  codes: string[];
  details?: Record<number, string>;
}

export const FIXTURE_SUPPLIERS: FixtureSupplier[] = [
  {
    tab: "AuroraAir",
    codes: ["SY", "SY", "IP:V", "SY", "SN:G", "SY", "SY", "IY", "?N", "SP:L", "?Y", "U?"],
    details: {
      2: "Fare families returned for selected markets only.",
      4: "Hold supported by the supplier; not yet built in the platform.",
      9: "Seat map available, paid seats only. See https://example.com/aurora/seats",
    },
  },
  {
    tab: "BorealisNdc",
    codes: ["SY", "IY", "?Y", "SY", "SY", "SP", "?N", "IN:G", "??", "IN:V", "SY", "SY"],
    details: { 7: "Cancellation documented in the supplier guide." },
  },
  {
    tab: "CirrusV2",
    name: "Cirrus V2",
    codes: ["??", "??", "?N", "??", "?N", "??", "??", "??", "?N:V", "??", "?N", "??"],
  },
  {
    tab: "DracoLegacy",
    note: "Legacy supplier entry. DracoV3 has its own tab.",
    codes: ["SY", "SN:E", "SN:E", "SY", "?N", "?N", "SY", "SN:D", "??", "??", "?N", "??"],
    details: { 7: "Supplier states cancellation is free within 24h; platform tests show a fee." },
  },
];

interface Row {
  area: string;
  feature: string;
  support: string;
  ndc: string;
  review: string;
  details: string;
}

function decode(s: FixtureSupplier): Row[] {
  if (s.codes.length !== CATALOG.length) throw new Error(`Fixture ${s.tab}: expected ${CATALOG.length} codes`);
  return CATALOG.map(([area, feature], i) => {
    const [status, review = ""] = s.codes[i].split(":");
    return {
      area,
      feature,
      support: SUPPORT[status[0]],
      ndc: NDC[status[1]],
      review: review ? REVIEW[review] : "",
      details: s.details?.[i] ?? "",
    };
  });
}

function counts(rows: Row[]) {
  const by = (pred: (r: Row) => boolean) => String(rows.filter(pred).length);
  return {
    checks: String(rows.length),
    implemented: by((r) => r.ndc === "Implemented"),
    partial: by((r) => r.ndc === "Partial"),
    notImplemented: by((r) => r.ndc === "Not implemented"),
    unknown: by((r) => r.ndc === "Unknown"),
    gaps: by((r) => r.review === "Gap"),
    verify: by((r) => r.review === "Needs verification"),
  };
}

function supplierSheet(s: FixtureSupplier, index: number): RawSheet {
  const rows = decode(s);
  const c = counts(rows);
  return {
    title: s.tab,
    gid: String(1000 + index),
    index,
    hidden: false,
    rows: [
      [],
      ["", s.name ?? s.tab],
      ["", "Implemented", "Partial", "Not implemented", "Unknown", "Supported gaps", s.note ?? ""],
      ["", c.implemented, c.partial, c.notImplemented, c.unknown, c.gaps],
      [],
      ["", "Area", "Feature", "Supplier support", "NDC status", "Review", "Details"],
      ...rows.map((r) => ["", r.area, r.feature, r.support, r.ndc, r.review, r.details]),
    ],
  };
}

function overviewSheet(suppliers: FixtureSupplier[]): RawSheet {
  const per = suppliers.map((s) => ({ s, c: counts(decode(s)) }));
  const total = counts(suppliers.flatMap(decode));
  return {
    title: "Overview",
    gid: "999",
    index: 0,
    hidden: false,
    rows: [
      [],
      ["", "NDC Supplier Feature Coverage (synthetic fixture)"],
      ["", "Invented data for automated tests. Not real supplier information."],
      [],
      ["", "Suppliers", "Checks reviewed", "Implemented", "Supported gaps", "Needs verification"],
      ["", String(suppliers.length), total.checks, total.implemented, total.gaps, total.verify],
      [],
      ["", "Supplier", "Checks", "Implemented", "Partial", "Not implemented", "Unknown", "Supported gaps", "Needs verification"],
      ...per.map(({ s, c }) => ["", s.tab, c.checks, c.implemented, c.partial, c.notImplemented, c.unknown, c.gaps, c.verify]),
      [],
      ["", "Definitions"],
      ["", "Inferred", "Support inferred from public documentation, not confirmed by the supplier."],
      ["", "Unknown", "No evidence either way yet."],
      ["", "Supported gap", "The supplier supports the feature but the platform has not implemented it."],
    ],
  };
}

/** Builds the synthetic workbook. Pass custom suppliers to build edge-case variants in tests. */
export function makeFixtureWorkbook(suppliers: FixtureSupplier[] = FIXTURE_SUPPLIERS): RawWorkbook {
  return {
    spreadsheetId: FIXTURE_SPREADSHEET_ID,
    title: "NDC Supplier Feature Coverage (fixture)",
    sheets: [overviewSheet(suppliers), ...suppliers.map((s, i) => supplierSheet(s, i + 1))],
  };
}
