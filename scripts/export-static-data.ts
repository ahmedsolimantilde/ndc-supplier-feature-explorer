/**
 * Publishes the encrypted snapshot used by the static GitHub Pages build.
 *
 * Reads the workbook with the same sources as the server (SHEETS_SOURCE / GOOGLE_* variables),
 * validates it, encrypts it with SITE_PASSWORD (AES-256-GCM, PBKDF2-SHA256) and writes
 *   public/data/dataset.enc.json   – encrypted dataset
 *   public/data/meta.json          – public metadata only: content hash, fetch time, schedule
 * Both files are gitignored. The workbook is only read, never modified.
 *
 * This runs in a PUBLIC GitHub Actions log, so it must never print workbook content, supplier
 * names, counts, the spreadsheet id, or error details that could contain any of them.
 *
 *   SITE_PASSWORD=… npm run export:data
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { encryptJson } from "../src/lib/crypto";
import { buildDataset } from "../src/lib/domain/parse";
import { DatasetSchema } from "../src/lib/domain/schema";
import { loadConfig, type ServerConfig } from "../src/server/config";
import { HttpError } from "../src/server/retry";
import { createSource, describeSource } from "../src/server/sources";

/** Errors whose message is known to contain no data or secrets. */
class SafeError extends Error {}

const SAFE_CONFIG_MESSAGES = [/^Invalid SHEETS_SOURCE/, /^SHEETS_SOURCE=api requires/, /^GOOGLE_SHEETS_SPREADSHEET_ID is not set/, /^GOOGLE_SERVICE_ACCOUNT_JSON is missing/];

function config(): ServerConfig {
  try {
    return loadConfig();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    // e.g. a JSON.parse error on the service-account secret would quote part of it: never print those.
    throw new SafeError(SAFE_CONFIG_MESSAGES.some((re) => re.test(msg)) ? msg : "Invalid Google credentials or source configuration.");
  }
}

async function main() {
  try {
    process.loadEnvFile?.(".env.local");
  } catch {
    /* optional locally; CI passes environment variables */
  }
  const password = process.env.SITE_PASSWORD ?? "";
  if (password.length < 8) throw new SafeError("SITE_PASSWORD must be set (at least 8 characters).");
  const intervalMinutes = Math.max(1, Number(process.env.SNAPSHOT_INTERVAL_MINUTES ?? 10) || 10);
  const outDir = path.resolve(process.env.SNAPSHOT_OUT_DIR ?? "public/data");

  const cfg = config();
  const fetchedAt = new Date().toISOString();
  const raw = await createSource(cfg)();
  const ds = DatasetSchema.parse(buildDataset(raw, { fetchedAt, source: describeSource(cfg) }));
  const payload = await encryptJson(ds, password);

  await mkdir(outDir, { recursive: true });
  const body = JSON.stringify(payload);
  await writeFile(path.join(outDir, "dataset.enc.json"), body);
  await writeFile(path.join(outDir, "meta.json"), JSON.stringify({ version: ds.version, fetchedAt, intervalMinutes }));
  console.log(`Encrypted snapshot written (${cfg.source} source, version ${ds.version.slice(0, 12)}, ${body.length} bytes).`);
}

main().catch((err: unknown) => {
  if (err instanceof SafeError) console.error(`Snapshot export failed: ${err.message}`);
  else {
    const name = err instanceof Error ? err.name : "Error";
    const status = err instanceof HttpError ? ` (HTTP ${err.status})` : "";
    console.error(`Snapshot export failed: ${name}${status}. Details are withheld from this log; run "npm run verify:live" locally to diagnose.`);
  }
  process.exit(1);
});
