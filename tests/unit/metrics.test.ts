import { describe, expect, it } from "vitest";
import { computeForLabel, groupBySupplier, orderedAreas, overviewCoverage, reconcile, summarize, uniqueFeatures } from "@/lib/domain/metrics";
import { buildDataset } from "@/lib/domain/parse";
import { DatasetSchema } from "@/lib/domain/schema";
import { makeFixtureWorkbook } from "../fixtures/workbook";

const opts = { fetchedAt: "2026-01-01T00:00:00.000Z", source: "test" };
const ds = DatasetSchema.parse(buildDataset(makeFixtureWorkbook(), opts));

describe("summarize", () => {
  it("counts NDC status and supplier support as independent dimensions", () => {
    const s = summarize(ds.features);
    expect(s.checks).toBe(48);
    expect(s.ndc).toMatchObject({ implemented: 17, partial: 3, not_implemented: 15, unknown: 13, unspecified: 0, other: 0 });
    expect(s.support.supported + s.support.inferred + s.support.unsupported + s.support.unknown).toBe(48);
    expect(s.supportedGaps).toBe(2);
    expect(s.needsVerification).toBe(3);
    expect(s.review).toMatchObject({ Gap: 2, "Needs verification": 3, "Legacy entry": 2, Discrepancy: 1, "Limited coverage": 1 });
    expect(s.coverage).toBeCloseTo(17 / 48);
  });

  it("computes the derived 'supported but not fully implemented' rule", () => {
    const by = groupBySupplier(ds.features);
    expect(summarize(by.get("auroraair")!).supportedNotFull).toBe(3);
    expect(summarize(by.get("borealisndc")!).supportedNotFull).toBe(3);
    expect(summarize(by.get("cirrusv2")!).supportedNotFull).toBe(0);
  });

  it("handles an empty list", () => {
    expect(summarize([]).coverage).toBe(0);
  });
});

describe("reconciliation against workbook numbers", () => {
  it("matches every Overview KPI, Overview table cell and tab stat for consistent data", () => {
    const rows = reconcile(ds);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.status === "mismatch")).toEqual([]);
    expect(rows.filter((r) => r.status === "not_reconciled")).toEqual([]);
  });

  it("reports a mismatch when the workbook total disagrees with the rows", () => {
    const raw = makeFixtureWorkbook();
    raw.sheets[0].rows[5][3] = "99"; // Overview "Implemented" KPI
    const bad = DatasetSchema.parse(buildDataset(raw, opts));
    const row = reconcile(bad).find((r) => r.scope === "Workbook totals" && r.label === "Implemented")!;
    expect(row).toMatchObject({ status: "mismatch", reportedNumeric: 99, computed: 17, cell: "D6" });
  });

  it("marks labels it cannot recompute as not reconciled instead of guessing", () => {
    expect(computeForLabel("Average score", ds.features)).toBeNull();
    expect(computeForLabel("Suppliers", ds.features, 4)).toBe(4);
    expect(computeForLabel("Not implemented", ds.features)).toBe(15);
    // A known NDC label with no matching rows is a real zero, not "cannot compute".
    expect(computeForLabel("Unsupported", ds.features)).toBe(0);
  });

  it("detects suppliers missing from the overview and overview rows without a tab", () => {
    const raw = makeFixtureWorkbook();
    raw.sheets[0].rows[8][1] = "GhostAir";
    const changed = DatasetSchema.parse(buildDataset(raw, opts));
    expect(overviewCoverage(changed)).toEqual({ missingTabs: ["GhostAir"], notInOverview: ["AuroraAir"] });
  });
});

describe("ordering helpers", () => {
  it("keeps workbook order for areas and features", () => {
    expect(orderedAreas(ds.suppliers)).toEqual(["Shopping", "Booking", "Servicing", "Ancillaries"]);
    const u = uniqueFeatures(ds.features);
    expect(u).toHaveLength(12);
    expect(u[0]).toMatchObject({ area: "Shopping", name: "Air shopping" });
  });
});
