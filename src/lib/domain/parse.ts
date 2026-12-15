import type { Dataset, Feature, Issue, Overview, RawSheet, RawWorkbook, SheetInfo, Stat, Supplier } from "./schema";
import { classifyNdc, classifyReview, classifySupport, norm } from "./status";

/* ------------------------------------------------------------------ helpers */

export function colLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function cellRef(row0: number, col0: number): string {
  return `${colLetter(col0)}${row0 + 1}`;
}

export function spreadsheetBaseUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}`;
}

export function sheetUrl(spreadsheetId: string, gid: string | null, range?: string): string {
  const base = `${spreadsheetBaseUrl(spreadsheetId)}/edit`;
  if (gid == null) return base;
  return `${base}#gid=${gid}${range ? `&range=${range}` : ""}`;
}

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();
}

const cell = (rows: string[][], r: number, c: number): string => (rows[r]?.[c] ?? "").trim();

const isRowEmpty = (row: string[] | undefined): boolean => !row || row.every((v) => v.trim() === "");

/** Parses a formatted numeric cell ("1,187", "42", "12.5%"). Returns null for non-numbers. */
export function parseNumeric(value: string): number | null {
  const v = value.replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d+)?%?$/.test(v)) return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

/** Spreadsheet error values (#REF!, #N/A, …) as they appear in formatted exports. */
export function isFormulaError(value: string): boolean {
  return /^#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|ERROR!|SPILL!|CALC!)$/i.test(value.trim());
}

/** Small, fast, deterministic string hash (cyrb53) used only for change detection. */
export function hashString(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/* ------------------------------------------------------------ header logic */

type Role = "area" | "feature" | "support" | "ndc" | "review" | "details" | "extra";

/** Maps a header label to a semantic role. Unknown headers are preserved as "extra". */
export function headerRole(header: string): Role {
  const h = norm(header);
  if (h === "area" || h === "category" || h === "functional area") return "area";
  if (h === "feature" || h === "capability") return "feature";
  if (h === "supplier support" || h === "support" || h === "supplier capability") return "support";
  if (h === "ndc status" || h === "ndc implementation" || h === "implementation status" || h === "ndc")
    return "ndc";
  if (h === "review" || h === "review status") return "review";
  if (h === "details" || h === "notes" || h === "description" || h === "detail") return "details";
  return "extra";
}

export interface HeaderInfo {
  row: number; // 0-based
  columns: { index: number; header: string; role: Role }[];
}

/** Finds the first row (within `maxScan` rows) that contains both an Area and a Feature header. */
export function findFeatureHeader(rows: string[][], maxScan = 30): HeaderInfo | null {
  for (let r = 0; r < Math.min(rows.length, maxScan); r++) {
    const row = rows[r] ?? [];
    const cols = row
      .map((v, index) => ({ index, header: v.trim(), role: headerRole(v) }))
      .filter((c) => c.header !== "");
    const roles = new Set(cols.map((c) => c.role));
    if (roles.has("area") && roles.has("feature")) return { row: r, columns: cols };
  }
  return null;
}

/**
 * Extracts "label row followed by value row" statistic blocks from rows [from, to).
 * Cells consumed by stats are added to `used`.
 */
export function extractStats(rows: string[][], from: number, to: number, used: Set<string>): Stat[] {
  const stats: Stat[] = [];
  for (let r = from; r < to - 1; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const label = cell(rows, r, c);
      if (!label || parseNumeric(label) !== null) continue;
      const value = cell(rows, r + 1, c);
      const numeric = parseNumeric(value);
      // A broken formula (e.g. #REF! after a tab was deleted) still marks a statistic; it is reported, not dropped.
      if (numeric === null && !isFormulaError(value)) continue;
      stats.push({ label, value, numeric, cell: cellRef(r + 1, c) });
      used.add(`${r}:${c}`);
      used.add(`${r + 1}:${c}`);
    }
  }
  return stats;
}

/* ------------------------------------------------------------ supplier tab */

export interface ParsedSupplier {
  supplier: Supplier;
  features: Feature[];
  issues: Issue[];
}

export function parseSupplierSheet(
  sheet: RawSheet,
  header: HeaderInfo,
  spreadsheetId: string,
  supplierId: string,
): ParsedSupplier {
  const { rows } = sheet;
  const issues: Issue[] = [];
  const used = new Set<string>();
  const reportedStats = extractStats(rows, 0, header.row, used);

  // Name and notes: free text above the header that is not part of the stats block.
  let name: string | null = null;
  const notes: { text: string; cell: string }[] = [];
  for (let r = 0; r < header.row; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const v = cell(rows, r, c);
      if (!v || used.has(`${r}:${c}`)) continue;
      if (name === null) name = v;
      else notes.push({ text: v, cell: cellRef(r, c) });
    }
  }
  if (name === null) name = sheet.title;
  if (norm(name) !== norm(sheet.title)) {
    issues.push({
      level: "info",
      sheet: sheet.title,
      row: null,
      message: `Supplier title cell "${name}" differs from tab name "${sheet.title}". The tab name is used as the identifier.`,
    });
  }

  const byRole = (role: Role) => header.columns.find((c) => c.role === role);
  const areaCol = byRole("area")!;
  const featureCol = byRole("feature")!;
  const supportCol = byRole("support");
  const ndcCol = byRole("ndc");
  const reviewCol = byRole("review");
  const detailsCol = byRole("details");
  const extraCols = header.columns.filter((c) => c.role === "extra");
  for (const role of ["support", "ndc", "review", "details"] as const) {
    if (!byRole(role)) {
      issues.push({ level: "warning", sheet: sheet.title, row: header.row + 1, message: `No "${role}" column found in header row.` });
    }
  }

  const minCol = Math.min(...header.columns.map((c) => c.index));
  const maxCol = Math.max(...header.columns.map((c) => c.index));
  const features: Feature[] = [];
  const areas: string[] = [];

  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r];
    if (isRowEmpty(row)) continue;
    const featureName = cell(rows, r, featureCol.index);
    if (!featureName) {
      issues.push({ level: "warning", sheet: sheet.title, row: r + 1, message: "Row has content but no feature name; skipped." });
      continue;
    }
    let area = cell(rows, r, areaCol.index);
    if (!area) {
      area = "(No area)";
      issues.push({ level: "warning", sheet: sheet.title, row: r + 1, message: `Feature "${featureName}" has no area.` });
    }
    if (!areas.includes(area)) areas.push(area);

    const supportRaw = supportCol ? cell(rows, r, supportCol.index) : "";
    const ndcRaw = ndcCol ? cell(rows, r, ndcCol.index) : "";
    const reviewRaw = reviewCol ? cell(rows, r, reviewCol.index) : "";
    const support = { raw: supportRaw, kind: classifySupport(supportRaw) };
    const ndc = { raw: ndcRaw, kind: classifyNdc(ndcRaw) };
    const review = { raw: reviewRaw, kind: classifyReview(reviewRaw) };
    if (support.kind === "other")
      issues.push({ level: "info", sheet: sheet.title, row: r + 1, message: `Unrecognised supplier-support value "${supportRaw}" shown as-is.` });
    if (ndc.kind === "other")
      issues.push({ level: "info", sheet: sheet.title, row: r + 1, message: `Unrecognised NDC status "${ndcRaw}" shown as-is.` });

    const extra: Record<string, string> = {};
    for (const c of extraCols) {
      const v = cell(rows, r, c.index);
      if (v) extra[c.header] = v;
    }

    features.push({
      id: `${sheet.title}!${r + 1}`,
      supplierId,
      supplierName: name,
      sheetTitle: sheet.title,
      gid: sheet.gid,
      row: r + 1,
      area,
      key: `${norm(area)}::${norm(featureName)}`,
      name: featureName,
      support,
      ndc,
      review,
      details: detailsCol ? cell(rows, r, detailsCol.index) : "",
      extra,
      sourceUrl: sheetUrl(spreadsheetId, sheet.gid, `${colLetter(minCol)}${r + 1}:${colLetter(maxCol)}${r + 1}`),
    });
  }

  // Duplicate feature names inside one tab are flagged, not merged.
  const seen = new Map<string, number>();
  for (const f of features) {
    const prev = seen.get(f.key);
    if (prev !== undefined)
      issues.push({ level: "warning", sheet: sheet.title, row: f.row, message: `Duplicate feature "${f.name}" in area "${f.area}" (also row ${prev}).` });
    else seen.set(f.key, f.row);
  }

  return {
    supplier: {
      id: supplierId,
      name,
      sheetTitle: sheet.title,
      gid: sheet.gid,
      sheetIndex: sheet.index,
      notes,
      reportedStats,
      areas,
      columns: header.columns.map((c) => ({ header: c.header, letter: colLetter(c.index), role: c.role })),
      headerRow: header.row + 1,
      sourceUrl: sheetUrl(spreadsheetId, sheet.gid),
    },
    features,
    issues,
  };
}

/* ------------------------------------------------------------ overview tab */

/** Detects an overview-style tab: a header row with a "Supplier" column and at least two other headers. */
export function findOverviewHeader(rows: string[][], maxScan = 30): { row: number; supplierCol: number } | null {
  for (let r = 0; r < Math.min(rows.length, maxScan); r++) {
    const row = rows[r] ?? [];
    const idx = row.findIndex((v) => norm(v) === "supplier" || norm(v) === "suppliers");
    if (idx === -1) continue;
    const others = row.filter((v, i) => i !== idx && v.trim() !== "").length;
    // A KPI label row also contains "Suppliers" – require the row below not to be purely numeric.
    const below = rows[r + 1] ?? [];
    const belowNumeric = below.filter((v) => v.trim() !== "").every((v) => parseNumeric(v) !== null || isFormulaError(v));
    if (others >= 2 && !belowNumeric) return { row: r, supplierCol: idx };
  }
  return null;
}

export function parseOverviewSheet(sheet: RawSheet, spreadsheetId: string): Overview | null {
  const { rows } = sheet;
  const header = findOverviewHeader(rows);
  if (!header) return null;
  const used = new Set<string>();
  const kpis = extractStats(rows, 0, header.row, used);

  let title: string | null = null;
  const subtitle: string[] = [];
  for (let r = 0; r < header.row; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const v = cell(rows, r, c);
      if (!v || used.has(`${r}:${c}`)) continue;
      if (title === null) title = v;
      else subtitle.push(v);
    }
  }

  const headerRow = rows[header.row] ?? [];
  const headerCols = headerRow
    .map((h, index) => ({ h: h.trim(), index }))
    .filter((x) => x.h !== "");
  const tableRows: Overview["table"]["rows"] = [];
  let r = header.row + 1;
  for (; r < rows.length; r++) {
    if (isRowEmpty(rows[r])) break;
    const supplier = cell(rows, r, header.supplierCol);
    if (!supplier) continue;
    const values: Record<string, string> = {};
    for (const hc of headerCols) if (hc.index !== header.supplierCol) values[hc.h] = cell(rows, r, hc.index);
    tableRows.push({ supplier, row: r + 1, values });
  }

  const definitions: Overview["definitions"] = [];
  const notes: string[] = [];
  for (; r < rows.length; r++) {
    const row = rows[r];
    if (isRowEmpty(row)) continue;
    const filled = (row ?? []).map((v) => v.trim()).filter(Boolean);
    if (filled.length === 2 && parseNumeric(filled[0]) === null) {
      definitions.push({ term: filled[0], definition: filled[1], row: r + 1 });
    } else {
      notes.push(filled.join(" — "));
    }
  }

  return {
    sheetTitle: sheet.title,
    gid: sheet.gid,
    title,
    subtitle,
    kpis,
    table: { headers: headerCols.map((h) => h.h), headerRow: header.row + 1, rows: tableRows },
    definitions,
    notes,
    sourceUrl: sheetUrl(spreadsheetId, sheet.gid),
  };
}

/* ---------------------------------------------------------------- dataset */

export interface BuildOptions {
  fetchedAt: string;
  source: string;
}

export function buildDataset(raw: RawWorkbook, opts: BuildOptions): Dataset {
  const issues: Issue[] = [];
  const suppliers: Supplier[] = [];
  const features: Feature[] = [];
  const sheets: SheetInfo[] = [];
  let overview: Overview | null = null;
  const usedIds = new Set<string>();

  const ordered = [...raw.sheets].sort((a, b) => a.index - b.index);
  for (const sheet of ordered) {
    const info: SheetInfo = {
      title: sheet.title,
      gid: sheet.gid,
      index: sheet.index,
      kind: "unrecognized",
      rowCount: sheet.rows.length,
      sourceUrl: sheetUrl(raw.spreadsheetId, sheet.gid),
    };
    sheets.push(info);
    if (sheet.hidden) {
      info.kind = "hidden";
      issues.push({ level: "info", sheet: sheet.title, row: null, message: "Hidden tab ignored." });
      continue;
    }
    const header = findFeatureHeader(sheet.rows);
    if (header) {
      let id = slugify(sheet.title) || `sheet${sheet.index}`;
      if (usedIds.has(id)) {
        let n = 2;
        while (usedIds.has(`${id}-${n}`)) n++;
        id = `${id}-${n}`;
      }
      usedIds.add(id);
      const parsed = parseSupplierSheet(sheet, header, raw.spreadsheetId, id);
      info.kind = "supplier";
      suppliers.push(parsed.supplier);
      features.push(...parsed.features);
      issues.push(...parsed.issues);
      if (parsed.features.length === 0)
        issues.push({ level: "warning", sheet: sheet.title, row: null, message: "Supplier tab has a header but no feature rows." });
      continue;
    }
    if (!overview) {
      const ov = parseOverviewSheet(sheet, raw.spreadsheetId);
      if (ov) {
        overview = ov;
        info.kind = "overview";
        continue;
      }
    }
    issues.push({
      level: "warning",
      sheet: sheet.title,
      row: null,
      message: "Tab not recognised (no Area/Feature header and not an overview). It is listed but not displayed.",
    });
  }

  if (!overview) issues.push({ level: "warning", sheet: null, row: null, message: "No overview tab found; official totals cannot be reconciled." });
  issues.push(...formulaErrorIssues(suppliers, overview));

  const content = JSON.stringify({ suppliers, features, overview, sheets: sheets.map((s) => [s.title, s.gid, s.kind]) });
  return {
    version: hashString(content),
    spreadsheetId: raw.spreadsheetId,
    spreadsheetTitle: raw.title,
    spreadsheetUrl: sheetUrl(raw.spreadsheetId, null),
    fetchedAt: opts.fetchedAt,
    source: opts.source,
    sheets,
    suppliers,
    features,
    overview,
    issues,
  };
}

const rowOfCell = (ref: string | null): number | null => {
  const n = Number((ref ?? "").replace(/^[A-Z]+/i, ""));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Warns about statistics and overview rows whose formulas return a spreadsheet error. */
export function formulaErrorIssues(suppliers: Supplier[], overview: Overview | null): Issue[] {
  const out: Issue[] = [];
  const statIssue = (sheet: string, st: Stat): Issue => ({
    level: "warning",
    sheet,
    row: rowOfCell(st.cell),
    message: `Statistic "${st.label}"${st.cell ? ` (${st.cell})` : ""} shows the spreadsheet error ${st.value}; its formula may refer to a deleted tab or range.`,
  });
  for (const s of suppliers) for (const st of s.reportedStats) if (isFormulaError(st.value)) out.push(statIssue(s.sheetTitle, st));
  if (overview) {
    for (const st of overview.kpis) if (isFormulaError(st.value)) out.push(statIssue(overview.sheetTitle, st));
    for (const row of overview.table.rows) {
      const broken = Object.entries(row.values).filter(([, v]) => isFormulaError(v));
      if (broken.length === 0) continue;
      out.push({
        level: "warning",
        sheet: overview.sheetTitle,
        row: row.row,
        message: `Overview row "${row.supplier}" shows ${broken[0][1]} in ${broken.map(([k]) => k).join(", ")}; it may refer to a deleted tab.`,
      });
    }
  }
  return out;
}
