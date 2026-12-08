import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { buildComparison, comparisonCsv } from "@/lib/domain/compare";
import { EMPTY_FILTER, isFilterActive, matchesFilter, NO_REVIEW } from "@/lib/domain/filters";
import { aid, boundsOf, buildGraph, countNodes, pathTo, ROOT_ID, sid, treeLayout, fid } from "@/lib/domain/graph";
import { groupBySupplier, uniqueFeatures } from "@/lib/domain/metrics";
import { buildDataset } from "@/lib/domain/parse";
import { DatasetSchema, type Feature } from "@/lib/domain/schema";
import { buildSearchIndex, search } from "@/lib/domain/search";
import { makeFixtureWorkbook } from "../fixtures/workbook";

const ds = DatasetSchema.parse(buildDataset(makeFixtureWorkbook(), { fetchedAt: "2026-01-01T00:00:00.000Z", source: "test" }));
const bySupplier = groupBySupplier(ds.features);
const matrix = new Map<string, Map<string, Feature>>();
for (const f of ds.features) {
  if (!matrix.has(f.key)) matrix.set(f.key, new Map());
  matrix.get(f.key)!.set(f.supplierId, f);
}

describe("filters", () => {
  const count = (flt: Partial<typeof EMPTY_FILTER>) => ds.features.filter((f) => matchesFilter(f, { ...EMPTY_FILTER, ...flt })).length;

  it("combines filters with AND and status values with OR", () => {
    expect(count({})).toBe(48);
    expect(count({ ndc: ["implemented"] })).toBe(17);
    expect(count({ ndc: ["implemented", "partial"] })).toBe(20);
    expect(count({ ndc: ["implemented"], suppliers: ["auroraair"] })).toBe(7);
    expect(count({ areas: ["Shopping"] })).toBe(12);
    expect(count({ review: ["Gap"] })).toBe(2);
    expect(count({ review: [NO_REVIEW] })).toBe(48 - 9);
    expect(count({ gapsOnly: true })).toBe(3 + 3 + 0 + 3);
  });

  it("searches names, statuses, details and supplier names with multiple terms", () => {
    expect(count({ q: "seat aurora" })).toBe(1);
    expect(count({ q: "example.com" })).toBe(1);
    expect(count({ q: "NOT IMPLEMENTED draco" })).toBe(6);
    expect(count({ q: "zzz" })).toBe(0);
  });

  it("reports whether any filter is active", () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
    expect(isFilterActive({ ...EMPTY_FILTER, gapsOnly: true })).toBe(true);
  });
});

describe("global search", () => {
  const index = buildSearchIndex(ds.suppliers, ds.features);
  it("ranks suppliers first, then areas and features", () => {
    const hits = search(index, "borealis");
    expect(hits[0]).toMatchObject({ type: "supplier", id: "borealisndc" });
    expect(hits.some((h) => h.type === "feature")).toBe(true);
  });
  it("finds supplier notes and returns nothing for an empty query", () => {
    expect(search(index, "DracoV3")[0]).toMatchObject({ type: "supplier", id: "dracolegacy" });
    expect(search(index, "   ")).toEqual([]);
  });
});

describe("graph model", () => {
  const base = {
    suppliers: ds.suppliers,
    featuresBySupplier: bySupplier,
    visible: () => true,
    hit: () => false,
    supplierHit: () => false,
    filterActive: false,
  };

  it("builds only the expanded part of the hierarchy", () => {
    const collapsed = buildGraph({ ...base, expanded: new Set() });
    expect(collapsed.nodes).toHaveLength(1 + 4);
    expect(collapsed.edges).toHaveLength(4);

    const expanded = new Set([sid("auroraair"), aid("auroraair", "Shopping")]);
    const g = buildGraph({ ...base, expanded });
    expect(g.nodes).toHaveLength(1 + 4 + 4 + 3);
    expect(g.nodes.map((n) => n.id)).toContain(fid("AuroraAir!7"));
    expect(countNodes(ds.suppliers, bySupplier, expanded, () => true)).toBe(g.nodes.length);
  });

  it("applies the status filter to feature leaves and dims empty branches", () => {
    const expanded = new Set([sid("cirrusv2"), aid("cirrusv2", "Shopping")]);
    const visible = (f: Feature) => f.ndc.kind === "implemented";
    const g = buildGraph({ ...base, expanded, visible, filterActive: true });
    const cirrus = g.nodes.find((n) => n.id === sid("cirrusv2"))!;
    expect(cirrus.data).toMatchObject({ kind: "supplier", matched: 0, total: 12, dim: true });
    expect(g.nodes.filter((n) => n.data.kind === "feature")).toHaveLength(0);
  });

  it("lays out the tree left-to-right in workbook order without overlaps", () => {
    const expanded = new Set([sid("auroraair"), sid("borealisndc"), aid("auroraair", "Booking")]);
    const g = buildGraph({ ...base, expanded });
    const pos = treeLayout(g.nodes, g.edges);
    expect(pos.size).toBe(g.nodes.length);
    const ys = ds.suppliers.map((s) => pos.get(sid(s.id))!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    for (const e of g.edges) expect(pos.get(e.target)!.x).toBeGreaterThan(pos.get(e.source)!.x);
    const byX = new Map<number, { y: number; h: number }[]>();
    for (const n of g.nodes) {
      const p = pos.get(n.id)!;
      byX.set(p.x, [...(byX.get(p.x) ?? []), { y: p.y, h: n.height }]);
    }
    for (const col of byX.values()) {
      col.sort((a, b) => a.y - b.y);
      for (let i = 1; i < col.length; i++) expect(col[i].y).toBeGreaterThanOrEqual(col[i - 1].y + col[i - 1].h);
    }
    const box = boundsOf(g.nodes, pos, new Set([ROOT_ID]))!;
    expect(box.width).toBeGreaterThan(0);
    expect(boundsOf(g.nodes, pos, new Set(["nope"]))).toBeNull();
  });

  it("computes breadcrumb paths", () => {
    const lookup = (id: string) => ds.features.find((f) => f.id === id);
    expect(pathTo(fid("AuroraAir!7"), lookup)).toEqual([ROOT_ID, sid("auroraair"), aid("auroraair", "Shopping"), fid("AuroraAir!7")]);
    expect(pathTo(aid("auroraair", "Booking"), lookup)).toEqual([ROOT_ID, sid("auroraair"), aid("auroraair", "Booking")]);
  });
});

describe("supplier comparison", () => {
  const rows = uniqueFeatures(ds.features);
  const opts = { areas: [], ndc: [], support: [], diffOnly: false, missingOnly: false, q: "", mode: "both" as const };

  it("counts what NDC implements for one selected supplier but not another", () => {
    const r = buildComparison(rows, matrix, ["auroraair", "cirrusv2"], opts);
    expect(r.rows).toHaveLength(12);
    expect(r.implemented.get("auroraair")).toBe(7);
    expect(r.missing.get("cirrusv2")).toBe(7);
    expect(r.missing.get("auroraair")).toBe(0);
    expect(r.rows.filter((x) => x.firstInArea).map((x) => x.area)).toEqual(["Shopping", "Booking", "Servicing", "Ancillaries"]);
  });

  it("supports differences-only and missing-only views", () => {
    const same = buildComparison(rows, matrix, ["auroraair", "auroraair"], { ...opts, diffOnly: true });
    expect(same.rows).toHaveLength(0);
    const missing = buildComparison(rows, matrix, ["auroraair", "borealisndc"], { ...opts, missingOnly: true });
    expect(missing.rows.every((row) => [...["auroraair", "borealisndc"]].some((id) => matrix.get(row.key)!.get(id)!.ndc.kind !== "implemented"))).toBe(true);
  });

  it("exports the visible matrix as CSV with raw values and source rows", () => {
    const sel = ds.suppliers.filter((s) => s.id === "auroraair" || s.id === "dracolegacy");
    const csv = parseCsv(comparisonCsv(rows.slice(0, 2), sel, matrix));
    expect(csv[0].slice(0, 3)).toEqual(["Area", "Feature", "AuroraAir – Supplier support"]);
    expect(csv[1].slice(0, 6)).toEqual(["Shopping", "Air shopping", "Supported", "Implemented", "", ""]);
    expect(csv[1]).toContain("AuroraAir!7");
  });
});
