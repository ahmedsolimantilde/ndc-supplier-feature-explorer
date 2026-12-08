import { createSign } from "node:crypto";
import type { RawSheet, RawWorkbook } from "@/lib/domain/schema";
import { FatalSourceError, fetchOk, HttpError, withRetry } from "../retry";

const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets";

export interface ApiAuth {
  serviceAccount: { email: string; privateKey: string } | null;
  apiKey: string | null;
}

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

let tokenCache: { token: string; exp: number; email: string } | null = null;

async function getAccessToken(sa: { email: string; privateKey: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.email === sa.email && tokenCache.exp - 60 > now) return tokenCache.token;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${b64url(signer.sign(sa.privateKey))}`;
  const res = await withRetry(() =>
    fetchOk(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    }),
  );
  const json = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: json.access_token, exp: now + json.expires_in, email: sa.email };
  return json.access_token;
}

/** Parses the start cell of an A1 range such as `'Supplier X'!B3:G96` → {row0, col0}. */
export function rangeStart(range: string): { row0: number; col0: number } {
  const ref = range.includes("!") ? range.slice(range.lastIndexOf("!") + 1) : range;
  const m = ref.match(/^([A-Z]+)?(\d+)?/i);
  let col0 = 0;
  if (m?.[1]) for (const ch of m[1].toUpperCase()) col0 = col0 * 26 + (ch.charCodeAt(0) - 64);
  return { row0: m?.[2] ? Number(m[2]) - 1 : 0, col0: m?.[1] ? col0 - 1 : 0 };
}

/** Re-anchors a values array to A1 so row/column indexes equal sheet coordinates. */
export function anchorToA1(values: string[][] | undefined, range: string): string[][] {
  const { row0, col0 } = rangeStart(range);
  const rows: string[][] = Array.from({ length: row0 }, () => []);
  for (const r of values ?? []) rows.push([...Array.from({ length: col0 }, () => ""), ...r.map((v) => String(v ?? ""))]);
  return rows;
}

const quoteSheet = (title: string) => `'${title.replace(/'/g, "''")}'`;

/** Reads the workbook through the Google Sheets API v4 (read-only scope). */
export async function fetchApiWorkbook(spreadsheetId: string, auth: ApiAuth): Promise<RawWorkbook> {
  const authorize = async (url: URL): Promise<RequestInit> => {
    if (auth.serviceAccount) return { headers: { authorization: `Bearer ${await getAccessToken(auth.serviceAccount)}` } };
    if (auth.apiKey) url.searchParams.set("key", auth.apiKey);
    return {};
  };
  const call = async <T>(url: URL): Promise<T> =>
    withRetry(async () => {
      try {
        const res = await fetchOk(url.toString(), await authorize(url));
        return (await res.json()) as T;
      } catch (err) {
        if (err instanceof HttpError && (err.status === 403 || err.status === 404 || err.status === 401)) {
          throw new FatalSourceError(
            `Google Sheets API returned ${err.status}. Check that the spreadsheet is shared with the service account (Viewer) and the Sheets API is enabled.`,
          );
        }
        throw err;
      }
    });

  const metaUrl = new URL(`${API}/${encodeURIComponent(spreadsheetId)}`);
  metaUrl.searchParams.set("fields", "properties.title,sheets.properties(sheetId,title,index,hidden)");
  const meta = await call<{
    properties?: { title?: string };
    sheets?: { properties: { sheetId: number; title: string; index: number; hidden?: boolean } }[];
  }>(metaUrl);
  const props = (meta.sheets ?? []).map((s) => s.properties);

  const sheets: RawSheet[] = [];
  for (let i = 0; i < props.length; i += 50) {
    const chunk = props.slice(i, i + 50);
    const url = new URL(`${API}/${encodeURIComponent(spreadsheetId)}/values:batchGet`);
    url.searchParams.set("valueRenderOption", "FORMATTED_VALUE");
    url.searchParams.set("majorDimension", "ROWS");
    for (const p of chunk) url.searchParams.append("ranges", quoteSheet(p.title));
    const data = await call<{ valueRanges?: { range: string; values?: string[][] }[] }>(url);
    chunk.forEach((p, j) => {
      const vr = data.valueRanges?.[j];
      sheets.push({
        title: p.title,
        gid: String(p.sheetId),
        index: p.index,
        hidden: Boolean(p.hidden),
        rows: vr ? anchorToA1(vr.values, vr.range) : [],
      });
    });
  }
  return { spreadsheetId, title: meta.properties?.title ?? null, sheets };
}
