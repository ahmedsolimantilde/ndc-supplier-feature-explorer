import { z } from "zod";

/**
 * Raw workbook as returned by any source adapter. Rows are 0-based (index 0 = sheet row 1)
 * and columns are 0-based (index 0 = column A). Every cell is the *formatted* string value.
 */
export const RawSheetSchema = z.object({
  title: z.string(),
  gid: z.string().nullable(),
  index: z.number().int(),
  hidden: z.boolean().default(false),
  rows: z.array(z.array(z.string())),
});
export type RawSheet = z.infer<typeof RawSheetSchema>;

export const RawWorkbookSchema = z.object({
  spreadsheetId: z.string(),
  title: z.string().nullable().default(null),
  sheets: z.array(RawSheetSchema),
});
export type RawWorkbook = z.infer<typeof RawWorkbookSchema>;

/** Normalised "kind" of a supplier-support value. The raw value is always kept alongside. */
export const SupportKind = z.enum(["supported", "inferred", "unsupported", "unknown", "unspecified", "other"]);
export type SupportKind = z.infer<typeof SupportKind>;

/** Normalised "kind" of an NDC implementation value. The raw value is always kept alongside. */
export const NdcKind = z.enum(["implemented", "partial", "not_implemented", "unsupported", "unknown", "unspecified", "other"]);
export type NdcKind = z.infer<typeof NdcKind>;

export const ReviewKind = z.enum([
  "none",
  "gap",
  "needs_verification",
  "limited_coverage",
  "discrepancy",
  "legacy",
  "different_limits",
  "other",
]);
export type ReviewKind = z.infer<typeof ReviewKind>;

export const FeatureSchema = z.object({
  /** Stable id: `<sheetTitle>!<row>` – directly traceable to the source row. */
  id: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  sheetTitle: z.string(),
  gid: z.string().nullable(),
  /** 1-based source row number. */
  row: z.number().int(),
  area: z.string(),
  /** Cross-supplier key (area + feature, case/space-insensitive). */
  key: z.string(),
  name: z.string(),
  support: z.object({ raw: z.string(), kind: SupportKind }),
  ndc: z.object({ raw: z.string(), kind: NdcKind }),
  review: z.object({ raw: z.string(), kind: ReviewKind }),
  details: z.string(),
  /** Any additional columns present in the source that the app does not know about. */
  extra: z.record(z.string(), z.string()),
  sourceUrl: z.string(),
});
export type Feature = z.infer<typeof FeatureSchema>;

export const StatSchema = z.object({
  label: z.string(),
  value: z.string(),
  numeric: z.number().nullable(),
  cell: z.string(),
});
export type Stat = z.infer<typeof StatSchema>;

export const SupplierSchema = z.object({
  id: z.string(),
  name: z.string(),
  sheetTitle: z.string(),
  gid: z.string().nullable(),
  sheetIndex: z.number().int(),
  notes: z.array(z.object({ text: z.string(), cell: z.string() })),
  /** Statistics block written on the supplier tab itself (e.g. the COUNTIF row). */
  reportedStats: z.array(StatSchema),
  /** Ordered list of areas as they appear on the tab. */
  areas: z.array(z.string()),
  columns: z.array(z.object({ header: z.string(), letter: z.string(), role: z.string() })),
  headerRow: z.number().int(),
  sourceUrl: z.string(),
});
export type Supplier = z.infer<typeof SupplierSchema>;

export const OverviewSchema = z.object({
  sheetTitle: z.string(),
  gid: z.string().nullable(),
  title: z.string().nullable(),
  subtitle: z.array(z.string()),
  kpis: z.array(StatSchema),
  table: z.object({
    headers: z.array(z.string()),
    headerRow: z.number().int(),
    rows: z.array(z.object({ supplier: z.string(), row: z.number().int(), values: z.record(z.string(), z.string()) })),
  }),
  definitions: z.array(z.object({ term: z.string(), definition: z.string(), row: z.number().int() })),
  notes: z.array(z.string()),
  sourceUrl: z.string(),
});
export type Overview = z.infer<typeof OverviewSchema>;

export const IssueSchema = z.object({
  level: z.enum(["info", "warning", "error"]),
  sheet: z.string().nullable(),
  row: z.number().int().nullable(),
  message: z.string(),
});
export type Issue = z.infer<typeof IssueSchema>;

export const SheetInfoSchema = z.object({
  title: z.string(),
  gid: z.string().nullable(),
  index: z.number().int(),
  kind: z.enum(["supplier", "overview", "unrecognized", "hidden"]),
  rowCount: z.number().int(),
  sourceUrl: z.string(),
});
export type SheetInfo = z.infer<typeof SheetInfoSchema>;

export const DatasetSchema = z.object({
  /** Content hash – changes only when the normalised data changes. */
  version: z.string(),
  spreadsheetId: z.string(),
  spreadsheetTitle: z.string().nullable(),
  spreadsheetUrl: z.string(),
  fetchedAt: z.string(),
  source: z.string(),
  sheets: z.array(SheetInfoSchema),
  suppliers: z.array(SupplierSchema),
  features: z.array(FeatureSchema),
  overview: OverviewSchema.nullable(),
  issues: z.array(IssueSchema),
});
export type Dataset = z.infer<typeof DatasetSchema>;

export const SyncStatusSchema = z.object({
  state: z.enum(["initializing", "syncing", "up_to_date", "stale", "failed"]),
  /** True when the last attempt succeeded and data is within the freshness window. */
  live: z.boolean(),
  /** True when the last successful sync is older than the staleness window. */
  stale: z.boolean(),
  hasData: z.boolean(),
  staleAfterSeconds: z.number(),
  version: z.string().nullable(),
  source: z.string(),
  intervalSeconds: z.number(),
  lastSuccessAt: z.string().nullable(),
  lastAttemptAt: z.string().nullable(),
  lastChangeAt: z.string().nullable(),
  nextSyncAt: z.string().nullable(),
  lastError: z.string().nullable(),
  consecutiveFailures: z.number().int(),
  serverTime: z.string(),
  /** Who read the sheet: the app server, the published snapshot (static mode) or this browser (static live mode). */
  channel: z.enum(["server", "snapshot", "browser"]).optional(),
  /** Static mode: when the published fallback snapshot was read from the sheet. */
  snapshotAt: z.string().nullable().optional(),
});
export type SyncStatus = z.infer<typeof SyncStatusSchema>;
