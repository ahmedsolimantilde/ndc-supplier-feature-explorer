import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "@/lib/csv";
import { classifyNdc, classifyReview, classifySupport, isSupportPositive, norm } from "@/lib/domain/status";

describe("parseCsv", () => {
  it("parses quoted fields, escaped quotes, embedded newlines and CRLF", () => {
    const text = 'a,"b, c","say ""hi"""\r\n"multi\nline",,x\r\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["multi\nline", "", "x"],
    ]);
  });

  it("strips a UTF-8 BOM and keeps a last row without trailing newline", () => {
    expect(parseCsv("﻿h1,h2\nv1,v2")).toEqual([
      ["h1", "h2"],
      ["v1", "v2"],
    ]);
  });

  it("keeps empty lines as rows so sheet row numbers stay aligned", () => {
    expect(parseCsv("a\n\nb\n")).toEqual([["a"], [""], ["b"]]);
  });
});

describe("toCsv", () => {
  it("quotes values that need it and round-trips through parseCsv", () => {
    const rows = [["Area", "Feature"], ["Shopping", 'Offer "price", v2\nnew']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it("neutralises spreadsheet formula injection", () => {
    const out = toCsv([["=HYPERLINK(\"x\")", "+1", "-2", "@cmd", "safe"]]);
    expect(out).toBe(`"'=HYPERLINK(""x"")",'+1,'-2,'@cmd,safe`);
  });
});

describe("status classification", () => {
  it("normalises case and whitespace like COUNTIF", () => {
    expect(norm("  Not   Implemented ")).toBe("not implemented");
  });

  it("maps the known vocabulary", () => {
    expect(classifySupport("Supported")).toBe("supported");
    expect(classifySupport("inferred")).toBe("inferred");
    expect(classifySupport("Unsupported")).toBe("unsupported");
    expect(classifySupport("Unknown")).toBe("unknown");
    expect(classifyNdc("Implemented")).toBe("implemented");
    expect(classifyNdc("Partial")).toBe("partial");
    expect(classifyNdc("Not implemented")).toBe("not_implemented");
    expect(classifyNdc("Unsupported")).toBe("unsupported");
    expect(classifyNdc("Unknown")).toBe("unknown");
    expect(classifyReview("Gap")).toBe("gap");
    expect(classifyReview("Needs verification")).toBe("needs_verification");
    expect(classifyReview("Legacy entry")).toBe("legacy");
  });

  it("keeps empty cells distinct from Unknown", () => {
    expect(classifySupport("")).toBe("unspecified");
    expect(classifyNdc("   ")).toBe("unspecified");
    expect(classifyReview("")).toBe("none");
  });

  it("never guesses unknown values", () => {
    expect(classifySupport("Maybe")).toBe("other");
    expect(classifyNdc("In progress")).toBe("other");
    expect(classifyReview("Something new")).toBe("other");
  });

  it("treats only Supported and Inferred as supplier-positive", () => {
    expect(isSupportPositive("supported")).toBe(true);
    expect(isSupportPositive("inferred")).toBe(true);
    expect(isSupportPositive("unknown")).toBe(false);
    expect(isSupportPositive("unspecified")).toBe(false);
  });
});
