import { describe, expect, it } from "vitest";
import { buildDataset } from "@/lib/domain/parse";
import { DatasetSchema, type Feature } from "@/lib/domain/schema";
import {
  allDataWorkbook,
  exportFileName,
  itemsToUpdate,
  itemsToUpdateWorkbook,
  makeSelection,
  statisticsWorkbook,
  updateReasons,
} from "@/lib/export/reports";
import { buildXlsx, colLetter, sheetNames, type Row, type WorkbookSpec } from "@/lib/export/xlsx";
import { crc32, zip } from "@/lib/export/zip";
import { makeFixtureWorkbook } from "../fixtures/workbook";

const NOW = new Date("2026-12-08T12:00:00Z");
const ds = DatasetSchema.parse(buildDataset(makeFixtureWorkbook(), { fetchedAt: NOW.toISOString(), source: "fixture" }));

/** Minimal unzip for tests: reads the central directory and inflates each entry. */
async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    let data: Uint8Array = bytes.slice(start, start + size);
    if (method === 8) {
      const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    expect(crc32(data)).toBe(crc);
    out.set(name, new TextDecoder().decode(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

describe("zip writer", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips entries (deflated and stored)", async () => {
    const big = "NDC ".repeat(500);
    const bytes = await zip([
      { name: "a.txt", data: big },
      { name: "dir/b.bin", data: new Uint8Array([1, 2, 3]) },
    ]);
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]); // "PK"
    const files = await unzip(bytes);
    expect(files.get("a.txt")).toBe(big);
    expect(files.get("dir/b.bin")).toBe("\u0001\u0002\u0003");
  });
});

describe("xlsx writer", () => {
  it("names columns like Excel", () => {
    expect([0, 25, 26, 701, 702].map(colLetter)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
  });

  it("makes sheet names valid and unique", () => {
    expect(sheetNames(["a/b:c*?", "Data", "data", "x".repeat(40), "", "History"])).toEqual([
      "a b c",
      "Data",
      "data (2)",
      "x".repeat(31),
      "Sheet",
      "History sheet",
    ]);
  });

  it("writes text as text (never formulas), escapes markup and drops invalid characters", async () => {
    const rows: Row[] = [["Header"], ["=HYPERLINK(\"http://x\")"], ["a < b & \"c\""], ["bad\u0001char"], [42], [{ v: 0.5, style: "percent" }], [{ v: "Open", link: "https://example.com/?a=1&b=2" }]];
    const spec: WorkbookSpec = { title: "T", sheets: [{ name: "Data", rows, filterHeaderRow: 1, freezeRows: 1 }] };
    const files = await unzip(await buildXlsx(spec, NOW));
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    const sst = files.get("xl/sharedStrings.xml")!;
    expect(sheet).not.toContain("<f>");
    expect(sst).toContain("=HYPERLINK(&quot;http://x&quot;)");
    expect(sst).toContain("a &lt; b &amp; &quot;c&quot;");
    expect(sst).toContain("badchar");
    expect(sheet).toContain("<v>42</v>");
    expect(sheet).toContain('<autoFilter ref="A1:A7"/>');
    expect(sheet).toContain('state="frozen"');
    expect(files.get("xl/worksheets/_rels/sheet1.xml.rels")).toContain('Target="https://example.com/?a=1&amp;b=2"');
    expect(files.get("xl/styles.xml")).toContain('<name val="Arial"/>');
    expect(files.get("xl/workbook.xml")).toContain('<sheet name="Data" sheetId="1" r:id="rId1"/>');
    expect(files.get("[Content_Types].xml")).toContain("/xl/worksheets/sheet1.xml");
  });
});

describe("reports", () => {
  const unknownSupport = (f: Feature) => f.support.kind === "unknown" || f.support.kind === "unspecified";
  const unknownNdc = (f: Feature) => f.ndc.kind === "unknown" || f.ndc.kind === "unspecified";

  it("selects all, one or several suppliers", () => {
    const all = makeSelection(ds);
    expect(all).toMatchObject({ all: true, fileTag: "all-suppliers" });
    expect(all.features).toHaveLength(48);
    const one = makeSelection(ds, ["auroraair"]);
    expect(one).toMatchObject({ all: false, fileTag: "auroraair", label: "AuroraAir" });
    expect(one.features.every((f) => f.supplierId === "auroraair")).toBe(true);
    const two = makeSelection(ds, ["cirrusv2", "auroraair"]);
    expect(two.suppliers.map((s) => s.id)).toEqual(["auroraair", "cirrusv2"]); // workbook order
    expect(exportFileName("statistics", two, NOW)).toBe("ndc-statistics-2-suppliers-2026-12-08.xlsx");
  });

  it("lists checks to update with the reason, per the chosen criteria", () => {
    const expected = ds.features.filter((f) => unknownSupport(f) || unknownNdc(f) || f.review.kind === "needs_verification");
    expect(itemsToUpdate(ds.features)).toHaveLength(expected.length);
    expect(itemsToUpdate(ds.features, { support: true, ndc: false, verification: false, inferred: false })).toHaveLength(ds.features.filter(unknownSupport).length);
    expect(itemsToUpdate(ds.features, { support: false, ndc: false, verification: false, inferred: true })).toHaveLength(ds.features.filter((f) => f.support.kind === "inferred").length);
    const f = expected.find((x) => unknownSupport(x) && unknownNdc(x))!;
    expect(updateReasons(f)).toEqual(expect.arrayContaining([expect.stringMatching(/^Supplier support is/), expect.stringMatching(/^NDC status is/)]));
  });

  it("builds an items-to-update workbook with one sheet per supplier that has items", async () => {
    const sel = makeSelection(ds);
    const spec = itemsToUpdateWorkbook(ds, sel, undefined, NOW);
    const withItems = new Set(itemsToUpdate(sel.features).map((i) => i.feature.supplierId));
    expect(spec.sheets.map((s) => s.name).slice(0, 2)).toEqual(["About", "Summary"]);
    expect(spec.sheets).toHaveLength(2 + withItems.size);
    const supplierSheet = spec.sheets[2];
    expect(supplierSheet.validations?.map((v) => v.col)).toEqual([10, 11]);
    expect(supplierSheet.validations?.[0].values).toEqual(expect.arrayContaining(["Supported", "Unknown"]));
    const files = await unzip(await buildXlsx(spec, NOW));
    expect(files.get("xl/sharedStrings.xml")).toContain("© 2026 Ahmed Soliman. All rights reserved.");
    expect(files.get("xl/worksheets/sheet3.xml")).toContain("<dataValidation type=\"list\"");
  });

  it("builds all-data and statistics workbooks whose figures match the rows", () => {
    const sel = makeSelection(ds);
    const all = allDataWorkbook(ds, sel, { perSupplier: true }, NOW);
    expect(all.sheets.find((s) => s.name === "All checks")!.rows).toHaveLength(1 + 48);
    expect(all.sheets).toHaveLength(4 + ds.suppliers.length);

    const stats = statisticsWorkbook(ds, sel, NOW);
    const summary = stats.sheets.find((s) => s.name === "Summary")!.rows;
    const value = (label: string) => summary.find((r) => r[0] === label)?.[1];
    expect(value("Checks")).toBe(48);
    expect(value("NDC status: Implemented")).toBe(17);
    expect(value("NDC status: Partial")).toBe(3);
    expect(value("NDC status: Not implemented")).toBe(15);
    expect(value("NDC status: Unknown")).toBe(13);
    expect(value("Supported gaps")).toBe(2);
    expect(value("Needs verification")).toBe(3);
    // Official Overview figures are checked against the rows when all suppliers are included.
    expect(summary.some((r) => r[3] === "No")).toBe(false);
    expect(stats.sheets.map((s) => s.name)).toContain("Rankings");

    const single = statisticsWorkbook(ds, makeSelection(ds, ["auroraair"]), NOW);
    expect(single.sheets.map((s) => s.name)).not.toContain("Rankings");
    expect(single.sheets.find((s) => s.name === "Summary")!.rows.some((r) => r[0] && typeof r[0] === "object" && "v" in r[0] && r[0].v === "Selection compared with all suppliers")).toBe(true);
  });
});
