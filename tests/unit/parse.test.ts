import { describe, expect, it } from "vitest";
import { buildDataset, findFeatureHeader, findOverviewHeader, isFormulaError, parseNumeric, slugify } from "@/lib/domain/parse";
import { reconcile } from "@/lib/domain/metrics";
import { DatasetSchema, type RawSheet, type RawWorkbook } from "@/lib/domain/schema";
import { makeFixtureWorkbook } from "../fixtures/workbook";

const opts = { fetchedAt: "2026-01-01T00:00:00.000Z", source: "test" };
const build = (raw: RawWorkbook) => DatasetSchema.parse(buildDataset(raw, opts));

function workbook(...sheets: Omit<RawSheet, "index" | "hidden" | "gid">[]): RawWorkbook {
  return { spreadsheetId: "sid", title: "T", sheets: sheets.map((s, i) => ({ gid: String(i + 1), hidden: false, index: i, ...s })) };
}

describe("helpers", () => {
  it("parses numeric cells only when they are plain numbers", () => {
    expect(parseNumeric("42")).toBe(42);
    expect(parseNumeric("1,234")).toBe(1234);
    expect(parseNumeric("Implemented")).toBeNull();
    expect(parseNumeric("")).toBeNull();
  });

  it("slugifies tab names", () => {
    expect(slugify("AuroraAir")).toBe("auroraair");
    expect(slugify("Cirrus V2 (old)")).toBe("cirrusv2old");
  });

  it("finds the header row wherever it is, by name", () => {
    const rows = [["x"], [], ["", "", "Feature", "Area"], ["", "", "A", "B"]];
    expect(findFeatureHeader(rows)?.row).toBe(2);
    expect(findFeatureHeader([["Feature only"]])).toBeNull();
  });
});

describe("buildDataset with the synthetic workbook", () => {
  const ds = build(makeFixtureWorkbook());

  it("discovers the overview and every supplier tab without hardcoded names", () => {
    expect(ds.sheets.map((s) => [s.title, s.kind])).toEqual([
      ["Overview", "overview"],
      ["AuroraAir", "supplier"],
      ["BorealisNdc", "supplier"],
      ["CirrusV2", "supplier"],
      ["DracoLegacy", "supplier"],
    ]);
    expect(ds.suppliers.map((s) => s.id)).toEqual(["auroraair", "borealisndc", "cirrusv2", "dracolegacy"]);
    expect(ds.features).toHaveLength(48);
  });

  it("keeps the source position and a deep link for every row", () => {
    const f = ds.features[0];
    expect(f.id).toBe("AuroraAir!7");
    expect(f.row).toBe(7);
    expect(f.area).toBe("Shopping");
    expect(f.name).toBe("Air shopping");
    expect(f.sourceUrl).toContain("#gid=1001&range=B7:G7");
    for (const feat of ds.features) expect(feat.row).toBeGreaterThan(6);
  });

  it("keeps raw status text next to the normalised kind", () => {
    const f = ds.features.find((x) => x.sheetTitle === "AuroraAir" && x.name === "Hold booking")!;
    expect(f.support).toEqual({ raw: "Supported", kind: "supported" });
    expect(f.ndc).toEqual({ raw: "Not implemented", kind: "not_implemented" });
    expect(f.review).toEqual({ raw: "Gap", kind: "gap" });
    expect(f.details).toMatch(/not yet built/);
  });

  it("reads the stats block, supplier notes and the name cell", () => {
    const draco = ds.suppliers.find((s) => s.id === "dracolegacy")!;
    expect(draco.notes).toEqual([{ text: "Legacy supplier entry. DracoV3 has its own tab.", cell: "G3" }]);
    expect(draco.reportedStats.map((s) => [s.label, s.numeric, s.cell])).toEqual([
      ["Implemented", 3, "B4"],
      ["Partial", 0, "C4"],
      ["Not implemented", 6, "D4"],
      ["Unknown", 3, "E4"],
      ["Supported gaps", 0, "F4"],
    ]);
    expect(draco.areas).toEqual(["Shopping", "Booking", "Servicing", "Ancillaries"]);
    expect(draco.headerRow).toBe(6);
  });

  it("flags a name cell that differs from the tab name", () => {
    expect(ds.suppliers.find((s) => s.id === "cirrusv2")!.name).toBe("Cirrus V2");
    expect(ds.issues.some((i) => i.sheet === "CirrusV2" && /differs from tab name/.test(i.message))).toBe(true);
  });

  it("parses the overview KPIs, table and definitions", () => {
    const ov = ds.overview!;
    expect(ov.title).toBe("NDC Supplier Feature Coverage (synthetic fixture)");
    expect(ov.kpis.map((k) => [k.label, k.numeric])).toEqual([
      ["Suppliers", 4],
      ["Checks reviewed", 48],
      ["Implemented", 17],
      ["Supported gaps", 2],
      ["Needs verification", 3],
    ]);
    expect(ov.table.rows.map((r) => r.supplier)).toEqual(["AuroraAir", "BorealisNdc", "CirrusV2", "DracoLegacy"]);
    expect(ov.table.rows[0].values.Implemented).toBe("7");
    expect(ov.definitions.map((d) => d.term)).toEqual(["Inferred", "Unknown", "Supported gap"]);
  });

  it("derives a content version that ignores fetch time but tracks cell changes", () => {
    const again = DatasetSchema.parse(buildDataset(makeFixtureWorkbook(), { ...opts, fetchedAt: "2030-01-01T00:00:00.000Z" }));
    expect(again.version).toBe(ds.version);
    const edited = makeFixtureWorkbook();
    edited.sheets[1].rows[6][4] = "Partial";
    expect(build(edited).version).not.toBe(ds.version);
  });
});

describe("buildDataset edge cases", () => {
  it("handles reordered and extra columns, blanks, unknown values, missing rows and duplicates", () => {
    const ds = build(
      workbook({
        title: "Odd Supplier",
        rows: [
          ["Odd Supplier"],
          ["NDC status", "Supplier support", "Feature", "Owner", "Area"],
          ["Implemented", "Supported", "Offer price", "Team A", "Shopping"],
          ["", "", "Order create", "", "Booking"],
          ["Beta", "Maybe", "Seat selection", "", "Ancillaries"],
          ["Partial", "", "", "", "Booking"],
          ["Unknown", "Unknown", "Refund", "", ""],
          ["Implemented", "Supported", "Offer price", "", "Shopping"],
          [],
        ],
      }),
    );
    const [s] = ds.suppliers;
    expect(s.columns.map((c) => c.role)).toEqual(["ndc", "support", "feature", "extra", "area"]);
    const byName = (n: string) => ds.features.filter((f) => f.name === n);
    expect(byName("Offer price")[0]).toMatchObject({ area: "Shopping", extra: { Owner: "Team A" }, ndc: { kind: "implemented" } });
    expect(byName("Order create")[0]).toMatchObject({ support: { raw: "", kind: "unspecified" }, ndc: { raw: "", kind: "unspecified" } });
    expect(byName("Seat selection")[0]).toMatchObject({ support: { raw: "Maybe", kind: "other" }, ndc: { raw: "Beta", kind: "other" } });
    expect(byName("Refund")[0].area).toBe("(No area)");
    expect(ds.features).toHaveLength(5); // the row without a feature name is skipped, not invented

    const messages = ds.issues.map((i) => i.message).join("\n");
    expect(messages).toMatch(/No "review" column/);
    expect(messages).toMatch(/No "details" column/);
    expect(messages).toMatch(/no feature name; skipped/);
    expect(messages).toMatch(/Feature "Refund" has no area/);
    expect(messages).toMatch(/Unrecognised supplier-support value "Maybe"/);
    expect(messages).toMatch(/Unrecognised NDC status "Beta"/);
    expect(messages).toMatch(/Duplicate feature "Offer price"/);
    expect(messages).toMatch(/No overview tab found/);
  });

  it("lists unrecognised and hidden tabs without displaying them", () => {
    const raw = workbook(
      { title: "Readme", rows: [["Just some notes"], ["nothing tabular"]] },
      { title: "Sup", rows: [["Area", "Feature"], ["A", "F"]] },
    );
    raw.sheets.push({ title: "Secret", gid: "9", index: 2, hidden: true, rows: [["Area", "Feature"], ["A", "F"]] });
    const ds = build(raw);
    expect(ds.sheets.map((s) => s.kind)).toEqual(["unrecognized", "supplier", "hidden"]);
    expect(ds.suppliers).toHaveLength(1);
    expect(ds.issues.some((i) => i.sheet === "Readme" && /not recognised/.test(i.message))).toBe(true);
  });

  it("gives colliding tab names distinct ids", () => {
    const ds = build(workbook({ title: "Air-X", rows: [["Area", "Feature"], ["A", "F"]] }, { title: "Air X", rows: [["Area", "Feature"], ["A", "F"]] }));
    expect(ds.suppliers.map((s) => s.id)).toEqual(["airx", "airx-2"]);
  });

  it("does not mistake a KPI label row for the overview table header", () => {
    const rows = [["Suppliers", "Checks", "Implemented"], ["3", "30", "10"], [], ["Supplier", "Checks", "Implemented"], ["A", "10", "5"]];
    expect(findOverviewHeader(rows)).toEqual({ row: 3, supplierCol: 0 });
  });

  it("recognises the Unsupported NDC status without an 'unrecognised' note", () => {
    const ds = build(workbook({ title: "Sup", rows: [["Implemented", "Unsupported"], ["0", "1"], ["Area", "Feature", "NDC status"], ["A", "F", "Unsupported"]] }));
    expect(ds.features[0].ndc).toEqual({ raw: "Unsupported", kind: "unsupported" });
    expect(ds.issues.filter((i) => /Unrecognised/.test(i.message))).toEqual([]);
    expect(reconcile(ds).map((r) => [r.label, r.status])).toEqual([
      ["Implemented", "match"],
      ["Unsupported", "match"],
    ]);
  });

  it("keeps KPI rows with spreadsheet errors as KPIs and reports the broken formulas", () => {
    expect(isFormulaError("#REF!")).toBe(true);
    expect(isFormulaError(" #N/A ")).toBe(true);
    expect(isFormulaError("#hashtag")).toBe(false);
    const ds = build(
      workbook(
        {
          title: "Overview",
          rows: [
            ["Suppliers", "Implemented"],
            ["2", "#REF!"],
            [],
            ["Supplier", "Implemented", "Partial"],
            ["Sup", "1", "0"],
            ["Gone", "#REF!", "#REF!"],
          ],
        },
        { title: "Sup", rows: [["Area", "Feature", "NDC status"], ["A", "F", "Implemented"]] },
      ),
    );
    expect(ds.overview?.kpis.map((k) => [k.label, k.value, k.numeric])).toEqual([
      ["Suppliers", "2", 2],
      ["Implemented", "#REF!", null],
    ]);
    expect(ds.overview?.table.rows.map((r) => r.supplier)).toEqual(["Sup", "Gone"]);
    const warnings = ds.issues.filter((i) => i.level === "warning").map((i) => i.message);
    expect(warnings).toContainEqual(expect.stringMatching(/Statistic "Implemented" \(B2\) shows the spreadsheet error #REF!/));
    expect(warnings).toContainEqual(expect.stringMatching(/Overview row "Gone" shows #REF! in Implemented, Partial/));
    const totals = reconcile(ds).filter((r) => r.scope === "Workbook totals");
    expect(totals.map((r) => [r.label, r.status])).toEqual([
      ["Suppliers", "mismatch"],
      ["Implemented", "mismatch"],
    ]);
  });
});
