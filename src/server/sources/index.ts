import { readFile } from "node:fs/promises";
import path from "node:path";
import { RawWorkbookSchema, type RawWorkbook } from "@/lib/domain/schema";
import type { ServerConfig } from "../config";
import { fetchApiWorkbook } from "./api";
import { fetchPublicWorkbook, PUBLIC_SOURCE_LABEL } from "./public";

export type WorkbookSource = () => Promise<RawWorkbook>;

export function describeSource(cfg: ServerConfig): string {
  if (cfg.source === "api") return cfg.serviceAccount ? "Google Sheets API v4 (service account)" : "Google Sheets API v4 (API key)";
  if (cfg.source === "public") return PUBLIC_SOURCE_LABEL;
  return `Fixture file (${cfg.fixturePath})`;
}

export function createSource(cfg: ServerConfig): WorkbookSource {
  switch (cfg.source) {
    case "api":
      return () => fetchApiWorkbook(cfg.spreadsheetId, { serviceAccount: cfg.serviceAccount, apiKey: cfg.apiKey });
    case "public":
      return () => fetchPublicWorkbook(cfg.spreadsheetId);
    case "fixture":
      return async () => {
        // Test/demo mode only: resolved at runtime and deliberately excluded from output file tracing.
        const file = path.resolve(/*turbopackIgnore: true*/ process.cwd(), cfg.fixturePath);
        return RawWorkbookSchema.parse(JSON.parse(await readFile(file, "utf8")));
      };
  }
}
