import { describe, expect, it, vi } from "vitest";
import type { RawWorkbook } from "@/lib/domain/schema";
import { SyncManager } from "@/server/sync";
import { makeFixtureWorkbook } from "../fixtures/workbook";

function setup(initial: RawWorkbook | Error = makeFixtureWorkbook()) {
  let next: RawWorkbook | Error = initial;
  let clock = Date.parse("2026-01-01T00:00:00Z");
  const source = vi.fn(async () => {
    if (next instanceof Error) throw next;
    return structuredClone(next);
  });
  const mgr = new SyncManager({ source, sourceLabel: "test source", intervalSeconds: 60, staleAfterSeconds: 180, now: () => clock, log: () => {} });
  return {
    mgr,
    source,
    set: (v: RawWorkbook | Error) => (next = v),
    advance: (ms: number) => (clock += ms),
  };
}

describe("SyncManager", () => {
  it("starts as initializing and becomes up to date after the first load", async () => {
    const { mgr } = setup();
    expect(mgr.status()).toMatchObject({ state: "initializing", hasData: false, live: false, version: null });
    const ds = await mgr.getDataset();
    expect(ds?.suppliers).toHaveLength(4);
    expect(mgr.status()).toMatchObject({ state: "up_to_date", hasData: true, live: true, stale: false, source: "test source", consecutiveFailures: 0 });
    expect(mgr.status().version).toBe(ds?.version);
  });

  it("de-duplicates concurrent refreshes", async () => {
    const { mgr, source } = setup();
    await Promise.all([mgr.sync("a"), mgr.sync("b"), mgr.getDataset()]);
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("keeps the last good snapshot when a refresh fails and reports the failure", async () => {
    const { mgr, set, advance } = setup();
    const first = await mgr.getDataset();
    set(new Error("HTTP 503 from docs.google.com"));
    advance(60_000);
    await mgr.sync("interval");
    expect(await mgr.getDataset()).toBe(first);
    expect(mgr.status()).toMatchObject({ state: "failed", live: false, hasData: true, stale: false, lastError: "HTTP 503 from docs.google.com", consecutiveFailures: 1 });

    advance(200_000); // past staleAfterSeconds since the last success
    await mgr.sync("interval");
    expect(mgr.status()).toMatchObject({ state: "failed", stale: true, consecutiveFailures: 2 });

    set(makeFixtureWorkbook());
    await mgr.sync("interval");
    expect(mgr.status()).toMatchObject({ state: "up_to_date", live: true, stale: false, lastError: null, consecutiveFailures: 0 });
  });

  it("reports stale data when no successful sync happened recently", async () => {
    const { mgr, advance } = setup();
    await mgr.getDataset();
    advance(181_000);
    expect(mgr.status()).toMatchObject({ state: "stale", stale: true, live: false });
  });

  it("only changes the version (and lastChangeAt) when the workbook content changes", async () => {
    const { mgr, set, advance } = setup();
    const v1 = (await mgr.getDataset())!.version;
    const changedAt = mgr.status().lastChangeAt;
    advance(60_000);
    await mgr.sync("interval");
    expect(mgr.status().version).toBe(v1);
    expect(mgr.status().lastChangeAt).toBe(changedAt);

    const edited = makeFixtureWorkbook();
    edited.sheets[1].rows[6][4] = "Partial";
    set(edited);
    advance(60_000);
    await mgr.sync("interval");
    expect(mgr.status().version).not.toBe(v1);
    expect(mgr.status().lastChangeAt).not.toBe(changedAt);
    const f = (await mgr.getDataset())!.features.find((x) => x.id === "AuroraAir!7")!;
    expect(f.ndc).toEqual({ raw: "Partial", kind: "partial" });
  });

  it("throttles forced refreshes to one per 10 seconds", async () => {
    const { mgr, source, advance } = setup();
    await mgr.getDataset();
    expect(await mgr.forceSync()).toEqual({ throttled: false });
    expect(await mgr.forceSync()).toEqual({ throttled: true });
    advance(10_001);
    expect(await mgr.forceSync()).toEqual({ throttled: false });
    expect(source).toHaveBeenCalledTimes(3);
  });

  it("accepts a header-only tab without inventing rows", async () => {
    const { mgr } = setup({ spreadsheetId: "x", title: null, sheets: [{ title: "A", gid: "1", index: 0, hidden: false, rows: [["Area", "Feature"], ["", ""]] }] });
    const ds = await mgr.getDataset();
    expect(ds?.features).toHaveLength(0);
    expect(ds?.issues.some((i) => /no feature rows/.test(i.message))).toBe(true);
  });

  it("reports the next scheduled sync once started", async () => {
    vi.useFakeTimers();
    try {
      const { mgr } = setup();
      mgr.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(mgr.status().nextSyncAt).not.toBeNull();
      mgr.stop();
      expect(mgr.status().nextSyncAt).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
