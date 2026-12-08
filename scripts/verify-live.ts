/**
 * Reads the real workbook with the configured source and checks that every number written in the
 * workbook (Overview KPIs, Overview per-supplier table, and each supplier tab's stats block) equals
 * the value recomputed from the feature rows. Read-only. Exit code 1 on any mismatch.
 *
 *   npm run verify:live            (uses .env.local / environment variables)
 */
import { buildDataset } from "../src/lib/domain/parse";
import { DatasetSchema } from "../src/lib/domain/schema";
import { overviewCoverage, reconcile, summarize } from "../src/lib/domain/metrics";
import { loadConfig } from "../src/server/config";
import { createSource, describeSource } from "../src/server/sources";

async function main() {
  try {
    process.loadEnvFile?.(".env.local");
  } catch {
    /* optional */
  }
  const cfg = loadConfig();
  console.log(`Source: ${describeSource(cfg)}`);
  const t0 = Date.now();
  const raw = await createSource(cfg)();
  const ds = DatasetSchema.parse(buildDataset(raw, { fetchedAt: new Date().toISOString(), source: describeSource(cfg) }));
  console.log(`Fetched ${raw.sheets.length} tabs in ${Date.now() - t0}ms → ${ds.suppliers.length} suppliers, ${ds.features.length} feature rows`);
  const s = summarize(ds.features);
  console.log("NDC:", s.ndc, "\nSupport:", s.support, "\nReview:", s.review);

  const rows = reconcile(ds);
  const mismatches = rows.filter((r) => r.status === "mismatch");
  const unreconciled = rows.filter((r) => r.status === "not_reconciled");
  console.log(`Reconciliation: ${rows.filter((r) => r.status === "match").length} match, ${mismatches.length} mismatch, ${unreconciled.length} not reconciled`);
  for (const r of mismatches) console.log(`  MISMATCH ${r.scope} · ${r.label}: sheet=${r.reported} app=${r.computed} (${r.cell})`);
  for (const r of unreconciled) console.log(`  not reconciled: ${r.scope} · ${r.label} = ${r.reported}`);
  const cov = overviewCoverage(ds);
  if (cov.missingTabs.length) console.log("Overview rows without a tab:", cov.missingTabs);
  if (cov.notInOverview.length) console.log("Tabs missing from Overview:", cov.notInOverview);
  const issues = ds.issues.filter((i) => i.level !== "info");
  console.log(`Issues: ${ds.issues.length} (${issues.length} warnings/errors)`);
  for (const i of issues) console.log(`  [${i.level}] ${i.sheet ?? "-"}${i.row ? `!${i.row}` : ""}: ${i.message}`);
  // Traceability: every feature has a source row and link.
  const untraceable = ds.features.filter((f) => !f.row || !f.sourceUrl.includes(`range=`));
  console.log(`Untraceable features: ${untraceable.length}`);
  if (mismatches.length || untraceable.length || ds.suppliers.length === 0) process.exit(1);
  console.log("OK – app calculations match the workbook.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
