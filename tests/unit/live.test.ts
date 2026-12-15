import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDataset } from "@/lib/domain/parse";
import type { Dataset, RawWorkbook } from "@/lib/domain/schema";
import { combineStatus, type SnapshotMeta } from "@/lib/client/static-data";
import { canReadLive, ensureLiveSync, getLiveState, LIVE_SOURCE, readLiveNow, stopLiveSync, type LiveState } from "@/lib/client/live-sync";
import { PUBLIC_SOURCE_LABEL } from "@/server/sources/public";
import { makeFixtureWorkbook } from "../fixtures/workbook";

const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const meta: SnapshotMeta = { version: "snap", fetchedAt: "2026-06-01T03:00:00.000Z", intervalMinutes: 10 };
const idleLive: LiveState = {
  active: false,
  disabledReason: null,
  syncing: false,
  lastSuccessAt: null,
  lastAttemptAt: null,
  lastChangeAt: null,
  nextAt: null,
  lastError: null,
  consecutiveFailures: 0,
  version: null,
};

describe("static-mode status with live reads", () => {
  it("falls back to the published snapshot when there is no live read", () => {
    const st = combineStatus(meta, idleLive, NOW)!;
    expect(st).toMatchObject({ channel: "snapshot", version: "snap", stale: true, state: "stale", live: false, snapshotAt: meta.fetchedAt });
  });

  it("shows the first live read as in progress instead of alarming", () => {
    const st = combineStatus(meta, { ...idleLive, active: true, syncing: true }, NOW)!;
    expect(st).toMatchObject({ channel: "snapshot", state: "syncing", stale: true });
  });

  it("reports the browser's live read once it is the newest copy", () => {
    const live = { ...idleLive, active: true, lastSuccessAt: new Date(NOW - 5_000).toISOString(), version: "live" };
    const st = combineStatus(meta, live, NOW)!;
    expect(st).toMatchObject({ channel: "browser", version: "live", live: true, stale: false, state: "up_to_date", intervalSeconds: 15 });
    expect(st.source).toContain(LIVE_SOURCE);
  });

  it("marks live data stale when reads keep failing, and prefers a newer snapshot", () => {
    const failing = { ...idleLive, active: true, lastSuccessAt: new Date(NOW - 10 * 60_000).toISOString(), version: "live", consecutiveFailures: 4, lastError: "HTTP 429" };
    expect(combineStatus(meta, failing, NOW)).toMatchObject({ channel: "browser", stale: true, state: "stale", live: false, lastError: "HTTP 429" });
    const newerSnapshot = { ...meta, fetchedAt: new Date(NOW - 60_000).toISOString() };
    expect(combineStatus(newerSnapshot, failing, NOW)).toMatchObject({ channel: "snapshot", version: "snap", lastError: "HTTP 429" });
  });

  it("reads live only when the snapshot came from the link-shared export", () => {
    expect(canReadLive({ source: PUBLIC_SOURCE_LABEL, spreadsheetId: "x" })).toBe(true);
    expect(canReadLive({ source: LIVE_SOURCE, spreadsheetId: "x" })).toBe(true);
    expect(canReadLive({ source: "Google Sheets API v4 (service account)", spreadsheetId: "x" })).toBe(false);
    expect(canReadLive({ source: "Fixture file (x.json)", spreadsheetId: "x" })).toBe(false);
  });
});

/* ------------------------------------------------------------------ live loop */

const csv = (rows: string[][]) => rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");

/** Serves a workbook the way Google's htmlview + CSV export endpoints do. */
function serve(wb: () => RawWorkbook, fail?: () => number | null) {
  return vi.fn(async (url: string) => {
    const status = fail?.();
    if (status) return new Response("slow down", { status, headers: { "retry-after": "1" } });
    const book = wb();
    if (url.endsWith("/htmlview")) {
      const items = book.sheets.map((s) => `items.push({name: "${s.title}", pageUrl: "https:\\/\\/x", gid: "${s.gid}",initialSheet: false});`);
      return new Response(`<title>${book.title} - Google Sheets</title><script>${items.join("\n")}</script>`, { status: 200 });
    }
    const gid = new URL(url).searchParams.get("gid");
    const sheet = book.sheets.find((s) => s.gid === gid)!;
    return new Response(csv(sheet.rows), { status: 200, headers: { "content-type": "text/csv" } });
  });
}

describe("live read loop", () => {
  let workbook: RawWorkbook;
  let shown: Dataset;
  const onData = vi.fn((ds: Dataset) => {
    shown = ds;
  });
  const onStatus = vi.fn();

  beforeEach(() => {
    workbook = makeFixtureWorkbook();
    shown = buildDataset(workbook, { fetchedAt: meta.fetchedAt, source: PUBLIC_SOURCE_LABEL });
    onData.mockClear();
    onStatus.mockClear();
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: vi.fn(), removeEventListener: vi.fn() });
  });

  afterEach(() => {
    stopLiveSync();
    vi.unstubAllGlobals();
  });

  const start = () => ensureLiveSync(workbook.spreadsheetId, { current: () => shown, onData, onStatus });

  it("replaces the snapshot once, then only when the sheet content changes", async () => {
    const fetchMock = serve(() => workbook);
    vi.stubGlobal("fetch", fetchMock);
    start();
    await readLiveNow();
    expect(onData).toHaveBeenCalledTimes(1); // same content, but now marked as a live read
    expect(shown.source).toBe(LIVE_SOURCE);
    expect(getLiveState()).toMatchObject({ active: true, syncing: false, consecutiveFailures: 0, version: shown.version, lastChangeAt: null });
    expect(fetchMock.mock.calls.every(([u]) => String(u).startsWith(`https://docs.google.com/spreadsheets/d/${workbook.spreadsheetId}/`))).toBe(true);

    await readLiveNow();
    expect(onData).toHaveBeenCalledTimes(1); // unchanged: no re-render

    const supplier = workbook.sheets[1];
    const header = supplier.rows.findIndex((r) => r.includes("NDC status"));
    const col = supplier.rows[header].indexOf("NDC status");
    supplier.rows[header + 1][col] = supplier.rows[header + 1][col] === "Implemented" ? "Partial" : "Implemented";
    const before = shown.version;
    await readLiveNow();
    expect(onData).toHaveBeenCalledTimes(2);
    expect(shown.version).not.toBe(before);
    expect(getLiveState().lastChangeAt).not.toBeNull();
    expect(onStatus).toHaveBeenCalled();
  });

  it("keeps the shown data and backs off when Google refuses", async () => {
    let refuse = false;
    vi.stubGlobal("fetch", serve(() => workbook, () => (refuse ? 400 : null)));
    start();
    await readLiveNow();
    const good = shown;
    refuse = true;
    await readLiveNow();
    const st = getLiveState();
    expect(shown).toBe(good);
    expect(st).toMatchObject({ consecutiveFailures: 1, lastError: "Google Sheets returned HTTP 400." });
    expect(Date.parse(st.nextAt!) - Date.now()).toBeGreaterThan(20_000); // backed off beyond the normal pause
  });

  it("stops for good when the sheet is no longer link-shared", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Sign in</html>", { status: 200 })));
    start();
    await readLiveNow();
    expect(getLiveState().disabledReason).toMatch(/not shared/);
    expect(getLiveState().nextAt).toBeNull();
    expect(onData).not.toHaveBeenCalled();
  });

  it("forgets everything when the site is locked", async () => {
    vi.stubGlobal("fetch", serve(() => workbook));
    start();
    await readLiveNow();
    stopLiveSync();
    expect(getLiveState()).toMatchObject({ active: false, lastSuccessAt: null, version: null });
    await readLiveNow(); // no-op once stopped
    expect(onData).toHaveBeenCalledTimes(1);
  });
});
