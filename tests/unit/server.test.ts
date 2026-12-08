import { afterEach, describe, expect, it, vi } from "vitest";
import { checkBasicAuth } from "@/proxy.server";
import { loadConfig as load } from "@/server/config";
import { FatalSourceError, HttpError, isRetryable, parseRetryAfter, withRetry } from "@/server/retry";
import { anchorToA1, rangeStart } from "@/server/sources/api";
import { decodeJsString, fetchPublicWorkbook, parseHtmlviewSheets, parseHtmlviewTitle } from "@/server/sources/public";

describe("retry", () => {
  const noSleep = { sleep: vi.fn(async () => {}), random: () => 0.5 };

  it("retries transient failures with backoff and then succeeds", async () => {
    const sleep = vi.fn(async () => {});
    let n = 0;
    const result = await withRetry(
      async () => {
        if (n++ < 2) throw new HttpError("busy", 503);
        return "ok";
      },
      { sleep, random: () => 0, baseMs: 100 },
    );
    expect(result).toBe("ok");
    expect(sleep.mock.calls.map((c) => (c as unknown[])[0])).toEqual([50, 100]);
  });

  it("honours Retry-After on 429", async () => {
    const sleep = vi.fn(async () => {});
    let n = 0;
    await withRetry(
      async () => {
        if (n++ === 0) throw new HttpError("rate limited", 429, 4000);
        return 1;
      },
      { sleep, random: () => 0 },
    );
    expect(sleep).toHaveBeenCalledWith(4000);
  });

  it("does not retry permission or configuration errors", async () => {
    const fn = vi.fn(async () => {
      throw new FatalSourceError("not shared");
    });
    await expect(withRetry(fn, noSleep)).rejects.toThrow("not shared");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(isRetryable(new HttpError("x", 404))).toBe(false);
    expect(isRetryable(new HttpError("x", 500))).toBe(true);
    expect(isRetryable(new TypeError("fetch failed"))).toBe(true);
  });

  it("gives up after the configured number of retries", async () => {
    const fn = vi.fn(async () => {
      throw new HttpError("down", 500);
    });
    await expect(withRetry(fn, { ...noSleep, retries: 2 })).rejects.toThrow("down");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("parses Retry-After seconds", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("garbage")).toBeNull();
  });
});

describe("config", () => {
  const loadConfig = (env: Record<string, string>) => load(env as unknown as NodeJS.ProcessEnv);
  const id = { GOOGLE_SHEETS_SPREADSHEET_ID: "abc" };

  it("defaults to link-shared mode without credentials", () => {
    expect(loadConfig({ ...id })).toMatchObject({ source: "public", spreadsheetId: "abc", intervalSeconds: 60, staleAfterSeconds: 180 });
  });

  it("switches to the API automatically when credentials exist", () => {
    expect(loadConfig({ ...id, GOOGLE_API_KEY: "k" })).toMatchObject({ source: "api", apiKey: "k" });
    const sa = { client_email: "svc@example.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nX\n-----END PRIVATE KEY-----\n" };
    const b64 = Buffer.from(JSON.stringify(sa)).toString("base64");
    expect(loadConfig({ ...id, GOOGLE_SERVICE_ACCOUNT_JSON: b64 }).serviceAccount).toEqual({ email: sa.client_email, privateKey: sa.private_key });
    expect(loadConfig({ ...id, GOOGLE_SERVICE_ACCOUNT_EMAIL: "e", GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: "a\\nb" }).serviceAccount).toEqual({ email: "e", privateKey: "a\nb" });
  });

  it("rejects invalid or incomplete configuration with a clear message", () => {
    expect(() => loadConfig({ ...id, SHEETS_SOURCE: "excel" })).toThrow(/Invalid SHEETS_SOURCE/);
    expect(() => loadConfig({ ...id, SHEETS_SOURCE: "api" })).toThrow(/requires/);
    expect(() => loadConfig({})).toThrow(/GOOGLE_SHEETS_SPREADSHEET_ID/);
    expect(() => loadConfig({ ...id, GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"x"}' })).toThrow(/private_key/);
  });

  it("clamps the sync interval", () => {
    expect(loadConfig({ ...id, SYNC_INTERVAL_SECONDS: "1" }).intervalSeconds).toBe(10);
    expect(loadConfig({ ...id, SYNC_INTERVAL_SECONDS: "999999" }).intervalSeconds).toBe(3600);
    expect(loadConfig({ SHEETS_SOURCE: "fixture", SYNC_INTERVAL_SECONDS: "1" })).toMatchObject({ intervalSeconds: 2, spreadsheetId: "fixture" });
    expect(loadConfig({ ...id, SYNC_INTERVAL_SECONDS: "30", STALE_AFTER_SECONDS: "5" }).staleAfterSeconds).toBe(30);
  });
});

describe("link-shared source", () => {
  const html = `<html><head><title>My Workbook &amp; Co - Google Sheets</title></head><script>
    items.push({name: "Overview", pageUrl: "https:\\/\\/docs.google.com\\/x?gid=11", gid: "11",initialSheet: true});
    items.push({name: "Air \\x26 Sea\\u0027s", pageUrl: "https:\\/\\/docs.google.com\\/x?gid=22", gid: "22",initialSheet: false});
  </script></html>`;

  it("extracts tab names and gids in order from the htmlview page", () => {
    expect(parseHtmlviewSheets(html)).toEqual([
      { title: "Overview", gid: "11" },
      { title: "Air & Sea's", gid: "22" },
    ]);
    expect(parseHtmlviewTitle(html)).toBe("My Workbook & Co");
    expect(decodeJsString("a\\/b\\\\c")).toBe("a/b\\c");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("downloads every tab as CSV and keeps the row grid", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/htmlview")) return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      const gid = new URL(url).searchParams.get("gid");
      return new Response(gid === "11" ? "Title\n\nA,B" : "x,\"y,z\"", { status: 200, headers: { "content-type": "text/csv" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const wb = await fetchPublicWorkbook("sheet-id");
    expect(wb.title).toBe("My Workbook & Co");
    expect(wb.sheets).toEqual([
      { title: "Overview", gid: "11", index: 0, hidden: false, rows: [["Title"], [""], ["A", "B"]] },
      { title: "Air & Sea's", gid: "22", index: 1, hidden: false, rows: [["x", "y,z"]] },
    ]);
    expect(fetchMock.mock.calls.every(([u]) => String(u).startsWith("https://docs.google.com/spreadsheets/d/sheet-id/"))).toBe(true);
  });

  it("fails clearly when the sheet is not link-shared", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Sign in</html>", { status: 200 })));
    await expect(fetchPublicWorkbook("private")).rejects.toThrow(/not shared/);
  });
});

describe("Sheets API helpers", () => {
  it("parses the start of an A1 range", () => {
    expect(rangeStart("'Supplier X'!B3:G96")).toEqual({ row0: 2, col0: 1 });
    expect(rangeStart("Overview!A1:Z1000")).toEqual({ row0: 0, col0: 0 });
    expect(rangeStart("'It''s'!AA10")).toEqual({ row0: 9, col0: 26 });
  });

  it("re-anchors returned values so indexes equal sheet coordinates", () => {
    expect(anchorToA1([["a", "b"], ["c"]], "'S'!B2:C3")).toEqual([[], ["", "a", "b"], ["", "c"]]);
    expect(anchorToA1(undefined, "S!A1:B2")).toEqual([]);
  });
});

describe("optional basic auth", () => {
  const header = (s: string) => `Basic ${Buffer.from(s).toString("base64")}`;
  it("accepts only the exact credentials", () => {
    expect(checkBasicAuth(header("admin:s3cret"), "admin", "s3cret")).toBe(true);
    expect(checkBasicAuth(header("admin:s3cret:x"), "admin", "s3cret")).toBe(false);
    expect(checkBasicAuth(header("admin:wrong"), "admin", "s3cret")).toBe(false);
    expect(checkBasicAuth(header("nocolon"), "admin", "s3cret")).toBe(false);
    expect(checkBasicAuth("Bearer abc", "admin", "s3cret")).toBe(false);
    expect(checkBasicAuth(null, "admin", "s3cret")).toBe(false);
    expect(checkBasicAuth("Basic !!!", "admin", "s3cret")).toBe(false);
  });
});
