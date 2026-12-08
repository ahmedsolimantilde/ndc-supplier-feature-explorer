/**
 * Writes the synthetic fixture workbook as JSON (used by SHEETS_SOURCE=fixture and the e2e tests).
 * Usage: npx tsx scripts/make-fixture.ts [output path]   (default: tests/fixtures/workbook.json)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeFixtureWorkbook } from "../tests/fixtures/workbook";

const out = path.resolve(process.argv[2] ?? "tests/fixtures/workbook.json");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(makeFixtureWorkbook(), null, 2)}\n`);
console.log(`Fixture workbook written to ${path.relative(process.cwd(), out)}`);
