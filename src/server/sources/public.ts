import { parseCsv } from "@/lib/csv";
import type { RawSheet, RawWorkbook } from "@/lib/domain/schema";
import { spreadsheetBaseUrl } from "@/lib/domain/parse";
import { FatalSourceError, fetchOk, withRetry } from "../retry";

/** Source label of snapshots made from the link-shared export (static mode reads live only for these). */
export const PUBLIC_SOURCE_LABEL = "Google Sheets link-shared export";

/** Decodes a JavaScript string literal body (\xHH, \uHHHH, \/, \\, \"). */
export function decodeJsString(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/g, (_, esc: string) => {
    if (esc[0] === "x" || esc[0] === "u") return String.fromCharCode(parseInt(esc.slice(1), 16));
    if (esc === "n") return "\n";
    if (esc === "t") return "\t";
    return esc;
  });
}

/** Extracts the tab list (name + gid, in workbook order) from the published htmlview page. */
export function parseHtmlviewSheets(html: string): { title: string; gid: string }[] {
  const re = /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)",\s*pageUrl:\s*"(?:[^"\\]|\\.)*",\s*gid:\s*"(\d+)"/g;
  const out: { title: string; gid: string }[] = [];
  for (const m of html.matchAll(re)) out.push({ title: decodeJsString(m[1]), gid: m[2] });
  return out;
}

export function parseHtmlviewTitle(html: string): string | null {
  const m = html.match(/<title>([^<]*)<\/title>/i);
  if (!m) return null;
  return m[1].replace(/\s+-\s+Google (Sheets|Drive)\s*$/i, "").replace(/&amp;/g, "&").trim() || null;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Reads a link-shared ("anyone with the link can view") spreadsheet without credentials:
 * one request for the tab list, then one CSV export per tab (bounded concurrency).
 */
export async function fetchPublicWorkbook(spreadsheetId: string): Promise<RawWorkbook> {
  const base = spreadsheetBaseUrl(spreadsheetId);
  const html = await withRetry(async () => (await fetchOk(`${base}/htmlview`)).text());
  const tabs = parseHtmlviewSheets(html);
  if (tabs.length === 0) {
    throw new FatalSourceError(
      "Could not read the tab list. The spreadsheet is probably not shared as 'anyone with the link can view'. Configure a service account (SHEETS_SOURCE=api).",
    );
  }
  const sheets = await mapLimit(tabs, 5, async (tab, index): Promise<RawSheet> => {
    const text = await withRetry(async () => {
      const res = await fetchOk(`${base}/export?format=csv&gid=${tab.gid}`);
      const type = res.headers.get("content-type") ?? "";
      if (!type.includes("csv")) throw new FatalSourceError(`Export of "${tab.title}" did not return CSV (got ${type}).`);
      return res.text();
    });
    return { title: tab.title, gid: tab.gid, index, hidden: false, rows: parseCsv(text) };
  });
  return { spreadsheetId, title: parseHtmlviewTitle(html), sheets };
}
