/**
 * Small, dependency-free .xlsx (Office Open XML SpreadsheetML) writer for the explorer's exports.
 * Supports what the reports need: several sheets, shared strings, a fixed set of styles (Arial),
 * column widths, frozen header rows, auto-filters, list validations and external hyperlinks.
 *
 * Every text value is written as a string cell, never as a formula, so workbook content such as
 * "=cmd|…" cannot execute when the file is opened.
 */
import { zip } from "./zip";

export type CellValue = string | number | boolean | null | undefined;

export type StyleName =
  | "default"
  | "header"
  | "title"
  | "subtitle"
  | "percent"
  | "integer"
  | "link"
  | "input"
  | "inputHeader"
  | "bold"
  | "wrap"
  | "note"
  | "percentBold"
  | "integerBold"
  | "points";

export interface Cell {
  v: CellValue;
  style?: StyleName;
  /** External URL, or "#Sheet name" for a link to another sheet in the file (cell A1). */
  link?: string;
}

export type Row = (CellValue | Cell)[];

export interface ListValidation {
  /** 0-based column index. */
  col: number;
  /** 1-based first and last row. */
  fromRow: number;
  toRow: number;
  values: string[];
}

export interface SheetSpec {
  name: string;
  rows: Row[];
  /** Column widths in characters (undefined = automatic). */
  widths?: (number | undefined)[];
  /** Number of rows to keep visible when scrolling (e.g. the header row's 1-based index). */
  freezeRows?: number;
  /** Number of columns to keep visible when scrolling horizontally. */
  freezeCols?: number;
  /** 1-based header row of a table to put an auto-filter on. */
  filterHeaderRow?: number;
  /** Last row of that table (default: the sheet's last row). Keeps total rows out of sorting. */
  filterLastRow?: number;
  validations?: ListValidation[];
}

export interface WorkbookSpec {
  title: string;
  creator?: string;
  sheets: SheetSpec[];
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/* --------------------------------------------------------------------------------------- styles */

// cellXfs index for each style (see STYLES_XML).
const STYLE_INDEX: Record<StyleName, number> = {
  default: 0,
  header: 1,
  title: 2,
  subtitle: 3,
  percent: 4,
  integer: 5,
  link: 6,
  input: 7,
  inputHeader: 8,
  bold: 9,
  wrap: 10,
  note: 11,
  percentBold: 12,
  integerBold: 13,
  points: 14,
};

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="+0.0;-0.0;0.0"/></numFmts>
<fonts count="6">
<font><sz val="10"/><color rgb="FF1F2937"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="14"/><color rgb="FF1F3864"/><name val="Arial"/><family val="2"/></font>
<font><i/><sz val="9"/><color rgb="FF595959"/><name val="Arial"/><family val="2"/></font>
<font><u/><sz val="10"/><color rgb="FF0563C1"/><name val="Arial"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FF1F2937"/><name val="Arial"/><family val="2"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFD966"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD9D9D9"/></left><right style="thin"><color rgb="FFD9D9D9"/></right><top style="thin"><color rgb="FFD9D9D9"/></top><bottom style="thin"><color rgb="FFD9D9D9"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="15">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/* -------------------------------------------------------------------------------------- helpers */

const MAX_CELL_TEXT = 32_767;

/** Removes characters that are not allowed in XML 1.0 and escapes markup. */
export function xmlText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 0-based column index → letters (0 → A, 26 → AA). */
export function colLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Valid, unique sheet names: ≤31 chars, none of []:*?/\, not blank, not "History". */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    let base = raw.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().replace(/^'+|'+$/g, "");
    if (!base || base.toLowerCase() === "history") base = base ? `${base} sheet` : "Sheet";
    base = base.slice(0, 31).trim();
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) {
      const suffix = ` (${i})`;
      name = base.slice(0, 31 - suffix.length).trim() + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

function quoteSheet(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function asCell(c: CellValue | Cell): Cell {
  return c !== null && typeof c === "object" ? c : { v: c };
}

function autoWidth(rows: Row[], col: number): number {
  let max = 8;
  for (const r of rows) {
    const c = r[col];
    if (c === undefined) continue;
    const v = asCell(c).v;
    if (v === null || v === undefined) continue;
    const len = typeof v === "number" ? String(Math.round(v * 100) / 100).length + 2 : String(v).split("\n").reduce((m, l) => Math.max(m, l.length), 0);
    if (len > max) max = len;
  }
  return Math.min(60, max + 2);
}

/* -------------------------------------------------------------------------------------- writer */

class SharedStrings {
  readonly list: string[] = [];
  private index = new Map<string, number>();
  count = 0;
  id(s: string): number {
    this.count++;
    let i = this.index.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(s);
      this.index.set(s, i);
    }
    return i;
  }
  xml(): string {
    const items = this.list
      .map((s) => {
        const preserve = /^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : "";
        return `<si><t${preserve}>${xmlText(s)}</t></si>`;
      })
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.count}" uniqueCount="${this.list.length}">${items}</sst>`;
  }
}

function filterRef(sheet: SheetSpec, lastRow: number, lastCol: number): { hr: number; endCol: number; endRow: number } | null {
  if (!sheet.filterHeaderRow) return null;
  const hr = sheet.filterHeaderRow;
  const width = sheet.rows[hr - 1]?.length ?? lastCol;
  return { hr, endCol: Math.max(0, width - 1), endRow: Math.max(hr, Math.min(lastRow, sheet.filterLastRow ?? lastRow)) };
}

function sheetXml(sheet: SheetSpec, sst: SharedStrings): { xml: string; links: string[]; lastRow: number; lastCol: number } {
  const links: { ref: string; url: string }[] = [];
  const internal: { ref: string; location: string; display: string }[] = [];
  const lastRow = Math.max(1, sheet.rows.length);
  const lastCol = Math.max(1, ...sheet.rows.map((r) => r.length));
  const rowsXml: string[] = [];
  sheet.rows.forEach((row, ri) => {
    const r = ri + 1;
    const cells: string[] = [];
    row.forEach((raw, ci) => {
      if (raw === undefined) return;
      const cell = asCell(raw);
      const ref = `${colLetter(ci)}${r}`;
      const style = STYLE_INDEX[cell.style ?? (cell.link ? "link" : "default")];
      const s = style ? ` s="${style}"` : "";
      const v = cell.v;
      if (cell.link && /^https?:\/\//i.test(cell.link)) links.push({ ref, url: cell.link });
      else if (cell.link?.startsWith("#")) internal.push({ ref, location: `${quoteSheet(cell.link.slice(1))}!A1`, display: String(v ?? "") });
      if (v === null || v === undefined || v === "") {
        if (style) cells.push(`<c r="${ref}"${s}/>`);
      } else if (typeof v === "number") {
        if (Number.isFinite(v)) cells.push(`<c r="${ref}"${s}><v>${v}</v></c>`);
        else if (style) cells.push(`<c r="${ref}"${s}/>`);
      } else if (typeof v === "boolean") {
        cells.push(`<c r="${ref}"${s} t="b"><v>${v ? 1 : 0}</v></c>`);
      } else {
        cells.push(`<c r="${ref}"${s} t="s"><v>${sst.id(String(v).slice(0, MAX_CELL_TEXT))}</v></c>`);
      }
    });
    rowsXml.push(`<row r="${r}">${cells.join("")}</row>`);
  });

  const widths = Array.from({ length: lastCol }, (_, i) => sheet.widths?.[i] ?? autoWidth(sheet.rows, i));
  const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;

  const fr = sheet.freezeRows ?? 0;
  const fc = sheet.freezeCols ?? 0;
  let pane = "";
  if (fr || fc) {
    const active = fr && fc ? "bottomRight" : fr ? "bottomLeft" : "topRight";
    pane =
      `<pane${fc ? ` xSplit="${fc}"` : ""}${fr ? ` ySplit="${fr}"` : ""} topLeftCell="${colLetter(fc)}${fr + 1}" activePane="${active}" state="frozen"/>` +
      `<selection pane="${active}" activeCell="${colLetter(fc)}${fr + 1}" sqref="${colLetter(fc)}${fr + 1}"/>`;
  }
  const views = `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>`;

  const fr2 = filterRef(sheet, lastRow, lastCol);
  const filter = fr2 ? `<autoFilter ref="A${fr2.hr}:${colLetter(fr2.endCol)}${fr2.endRow}"/>` : "";

  const dv = (sheet.validations ?? [])
    .map((val) => {
      // Excel limits an inline list to 255 characters; values with commas or quotes cannot be listed.
      const values = val.values.filter((x) => x && !/[,"]/.test(x));
      let list = "";
      for (const x of values) {
        const next = list ? `${list},${x}` : x;
        if (next.length > 250) break;
        list = next;
      }
      if (!list || val.toRow < val.fromRow) return "";
      const sqref = `${colLetter(val.col)}${val.fromRow}:${colLetter(val.col)}${val.toRow}`;
      return `<dataValidation type="list" errorStyle="warning" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="Not in the list" error="This value is not one of the workbook's values. Keep it anyway?" sqref="${sqref}"><formula1>"${xmlText(list)}"</formula1></dataValidation>`;
    })
    .filter(Boolean);
  const dvXml = dv.length ? `<dataValidations count="${dv.length}">${dv.join("")}</dataValidations>` : "";

  const linkItems = [
    ...links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`),
    ...internal.map((l) => `<hyperlink ref="${l.ref}" location="${xmlText(l.location)}" display="${xmlText(l.display)}"/>`),
  ];
  const linkXml = linkItems.length ? `<hyperlinks>${linkItems.join("")}</hyperlinks>` : "";

  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<dimension ref="A1:${colLetter(lastCol - 1)}${lastRow}"/>${views}<sheetFormatPr defaultRowHeight="13.2"/>${cols}` +
    `<sheetData>${rowsXml.join("")}</sheetData>${filter}${dvXml}${linkXml}` +
    `<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
  return { xml, links: links.map((l) => l.url), lastRow, lastCol };
}

export async function buildXlsx(spec: WorkbookSpec, now = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  if (!spec.sheets.length) throw new Error("A workbook needs at least one sheet.");
  const names = sheetNames(spec.sheets.map((s) => s.name));
  const sst = new SharedStrings();
  const files: { name: string; data: string }[] = [];
  const definedNames: string[] = [];

  spec.sheets.forEach((sheet, i) => {
    const { xml, links, lastRow, lastCol } = sheetXml(sheet, sst);
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: xml });
    if (links.length) {
      const rels = links
        .map((url, j) => `<Relationship Id="rId${j + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlText(url)}" TargetMode="External"/>`)
        .join("");
      files.push({
        name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
      });
    }
    const f = filterRef(sheet, lastRow, lastCol);
    if (f) {
      definedNames.push(
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xmlText(quoteSheet(names[i]))}!$A$${f.hr}:$${colLetter(f.endCol)}$${f.endRow}</definedName>`,
      );
    }
  });

  const n = spec.sheets.length;
  const sheetsXml = names.map((name, i) => `<sheet name="${xmlText(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="16000" activeTab="0"/></bookViews>` +
    `<sheets>${sheetsXml}</sheets>${definedNames.length ? `<definedNames>${definedNames.join("")}</definedNames>` : ""}</workbook>`;

  const wbRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
    `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    `</Relationships>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
    `</Relationships>`;

  const iso = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const core =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${xmlText(spec.title)}</dc:title><dc:creator>${xmlText(spec.creator ?? "NDC Supplier Feature Coverage Explorer")}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`;
  const app =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">` +
    `<Application>NDC Supplier Feature Coverage Explorer</Application></Properties>`;

  return zip(
    [
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rootRels },
      { name: "docProps/core.xml", data: core },
      { name: "docProps/app.xml", data: app },
      { name: "xl/workbook.xml", data: workbook },
      { name: "xl/_rels/workbook.xml.rels", data: wbRels },
      { name: "xl/styles.xml", data: STYLES_XML },
      ...files,
      { name: "xl/sharedStrings.xml", data: sst.xml() },
    ],
    now,
  );
}
