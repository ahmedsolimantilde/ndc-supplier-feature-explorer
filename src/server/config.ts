export type SourceMode = "api" | "public" | "fixture";

export interface ServerConfig {
  spreadsheetId: string;
  source: SourceMode;
  intervalSeconds: number;
  staleAfterSeconds: number;
  fixturePath: string;
  serviceAccount: { email: string; privateKey: string } | null;
  apiKey: string | null;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function readServiceAccount(env: NodeJS.ProcessEnv): ServerConfig["serviceAccount"] {
  const json = env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (json) {
    const text = json.startsWith("{") ? json : Buffer.from(json, "base64").toString("utf8");
    const parsed = JSON.parse(text) as { client_email?: string; private_key?: string };
    if (parsed.client_email && parsed.private_key) return { email: parsed.client_email, privateKey: parsed.private_key };
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.");
  }
  const email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const key = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (email && key) return { email, privateKey: key.replace(/\\n/g, "\n") };
  return null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const requested = (env.SHEETS_SOURCE ?? "auto").trim().toLowerCase();
  const serviceAccount = readServiceAccount(env);
  const apiKey = env.GOOGLE_API_KEY?.trim() || null;

  let source: SourceMode;
  if (requested === "auto") source = serviceAccount || apiKey ? "api" : "public";
  else if (requested === "api" || requested === "public" || requested === "fixture") source = requested;
  else throw new Error(`Invalid SHEETS_SOURCE "${requested}". Use auto, api, public or fixture.`);

  if (source === "api" && !serviceAccount && !apiKey) {
    throw new Error("SHEETS_SOURCE=api requires GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_SERVICE_ACCOUNT_EMAIL/PRIVATE_KEY or GOOGLE_API_KEY.");
  }

  const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim() ?? "";
  if (!spreadsheetId && source !== "fixture") {
    throw new Error("GOOGLE_SHEETS_SPREADSHEET_ID is not set. Copy .env.example to .env.local and fill it in.");
  }

  const intervalSeconds = clamp(Number(env.SYNC_INTERVAL_SECONDS ?? 60) || 60, source === "fixture" ? 2 : 10, 3600);
  const staleAfterSeconds = Math.max(intervalSeconds, Number(env.STALE_AFTER_SECONDS ?? intervalSeconds * 3) || intervalSeconds * 3);

  return {
    spreadsheetId: spreadsheetId || "fixture",
    source,
    intervalSeconds,
    staleAfterSeconds,
    fixturePath: env.FIXTURE_PATH?.trim() || "tests/fixtures/workbook.json",
    serviceAccount,
    apiKey,
  };
}
