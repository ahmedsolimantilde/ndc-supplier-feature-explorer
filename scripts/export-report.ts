/**
 * Writes the Excel reports from the configured source – the same files the web app's Excel Export
 * page produces. Read-only towards the workbook.
 *
 *   npm run report -- <items-to-update|all-data|statistics|all> [--suppliers id1,id2] [--out dir]
 *                     [--no-per-supplier] [--inferred] [--no-support] [--no-ndc] [--no-verification]
 *
 * Local use only: the files contain workbook data, so never run this in a public CI log.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildDataset } from "../src/lib/domain/parse";
import { DatasetSchema } from "../src/lib/domain/schema";
import {
  allDataWorkbook,
  DEFAULT_UPDATE_CRITERIA,
  exportFileName,
  itemsToUpdateWorkbook,
  makeSelection,
  statisticsWorkbook,
  type ReportKind,
} from "../src/lib/export/reports";
import { buildXlsx } from "../src/lib/export/xlsx";
import { loadConfig } from "../src/server/config";
import { createSource, describeSource } from "../src/server/sources";

const KINDS: ReportKind[] = ["items-to-update", "all-data", "statistics"];

async function main() {
  try {
    process.loadEnvFile?.(".env.local");
  } catch {
    /* optional */
  }
  const args = process.argv.slice(2);
  const kindArg = args.find((a) => !a.startsWith("--")) ?? "all";
  const kinds = kindArg === "all" ? KINDS : KINDS.filter((k) => k === kindArg);
  if (!kinds.length) throw new Error(`Unknown report "${kindArg}". Use ${KINDS.join(", ")} or all.`);
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const outDir = path.resolve(opt("--out") ?? "exports");
  const ids = opt("--suppliers")?.split(",").map((s) => s.trim()).filter(Boolean);

  const cfg = loadConfig();
  const raw = await createSource(cfg)();
  const ds = DatasetSchema.parse(buildDataset(raw, { fetchedAt: new Date().toISOString(), source: describeSource(cfg) }));
  const sel = makeSelection(ds, ids);
  if (!sel.suppliers.length) throw new Error("No supplier matches --suppliers.");
  const criteria = {
    support: !args.includes("--no-support") && DEFAULT_UPDATE_CRITERIA.support,
    ndc: !args.includes("--no-ndc") && DEFAULT_UPDATE_CRITERIA.ndc,
    verification: !args.includes("--no-verification") && DEFAULT_UPDATE_CRITERIA.verification,
    inferred: args.includes("--inferred"),
  };

  await mkdir(outDir, { recursive: true });
  const now = new Date();
  for (const kind of kinds) {
    const spec =
      kind === "items-to-update"
        ? itemsToUpdateWorkbook(ds, sel, criteria, now)
        : kind === "all-data"
          ? allDataWorkbook(ds, sel, { perSupplier: !args.includes("--no-per-supplier") }, now)
          : statisticsWorkbook(ds, sel, now);
    const file = path.join(outDir, exportFileName(kind, sel, now));
    const bytes = await buildXlsx(spec, now);
    await writeFile(file, bytes);
    console.log(`${file}  (${spec.sheets.length} sheets, ${bytes.length} bytes)`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
