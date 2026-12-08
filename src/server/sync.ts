import { buildDataset } from "@/lib/domain/parse";
import { DatasetSchema, type Dataset, type SyncStatus } from "@/lib/domain/schema";
import { loadConfig } from "./config";
import { createSource, describeSource, type WorkbookSource } from "./sources";

export interface SyncManagerOptions {
  source: WorkbookSource;
  sourceLabel: string;
  intervalSeconds: number;
  staleAfterSeconds: number;
  now?: () => number;
  log?: (msg: string) => void;
}

/**
 * Keeps the last good snapshot of the workbook in memory and refreshes it in the background.
 * - Concurrent refresh requests are de-duplicated (single in-flight promise).
 * - A failed refresh never discards the last good snapshot; status turns "failed"/"stale" instead.
 * - The dataset version is a content hash, so clients only re-download when data really changed.
 */
export class SyncManager {
  private snapshot: Dataset | null = null;
  private inflight: Promise<Dataset | null> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSuccessAt: number | null = null;
  private lastAttemptAt: number | null = null;
  private lastChangeAt: number | null = null;
  private lastForcedAt = 0;
  private lastError: string | null = null;
  private consecutiveFailures = 0;
  private readonly now: () => number;
  private readonly log: (msg: string) => void;

  constructor(private readonly opts: SyncManagerOptions) {
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((m) => console.info(`[sync] ${m}`));
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sync("interval"), this.opts.intervalSeconds * 1000);
    (this.timer as { unref?: () => void }).unref?.();
    void this.sync("startup");
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Returns the current snapshot, loading it first if none exists yet. */
  async getDataset(): Promise<Dataset | null> {
    if (!this.snapshot) await this.sync("on-demand");
    return this.snapshot;
  }

  /** Manual refresh; throttled to one forced refresh every 10 seconds. */
  async forceSync(): Promise<{ throttled: boolean }> {
    if (this.now() - this.lastForcedAt < 10_000) {
      if (this.inflight) await this.inflight;
      return { throttled: true };
    }
    this.lastForcedAt = this.now();
    await this.sync("manual");
    return { throttled: false };
  }

  sync(reason: string): Promise<Dataset | null> {
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      const started = this.now();
      this.lastAttemptAt = started;
      try {
        const raw = await this.opts.source();
        const ds = DatasetSchema.parse(buildDataset(raw, { fetchedAt: new Date(started).toISOString(), source: this.opts.sourceLabel }));
        const changed = ds.version !== this.snapshot?.version;
        if (changed) {
          this.snapshot = ds;
          this.lastChangeAt = this.now();
        } else if (this.snapshot) {
          this.snapshot = { ...this.snapshot, fetchedAt: ds.fetchedAt };
        }
        this.lastSuccessAt = this.now();
        this.lastError = null;
        this.consecutiveFailures = 0;
        this.log(`${reason}: ok in ${this.now() - started}ms, ${ds.suppliers.length} suppliers, ${ds.features.length} rows${changed ? ", data changed" : ""}`);
      } catch (err) {
        this.consecutiveFailures++;
        this.lastError = err instanceof Error ? err.message : String(err);
        this.log(`${reason}: failed (${this.consecutiveFailures}x): ${this.lastError}`);
      } finally {
        this.inflight = null;
      }
      return this.snapshot;
    })();
    return this.inflight;
  }

  status(): SyncStatus {
    const now = this.now();
    const iso = (t: number | null) => (t == null ? null : new Date(t).toISOString());
    const stale = this.lastSuccessAt == null || now - this.lastSuccessAt > this.opts.staleAfterSeconds * 1000;
    let state: SyncStatus["state"];
    if (this.lastAttemptAt == null) state = "initializing";
    else if (this.inflight) state = this.snapshot ? "syncing" : "initializing";
    else if (this.lastError) state = "failed";
    else if (stale) state = "stale";
    else state = "up_to_date";
    return {
      state,
      live: (state === "up_to_date" || state === "syncing") && !stale,
      stale: this.snapshot != null && stale,
      hasData: this.snapshot != null,
      staleAfterSeconds: this.opts.staleAfterSeconds,
      version: this.snapshot?.version ?? null,
      source: this.opts.sourceLabel,
      intervalSeconds: this.opts.intervalSeconds,
      lastSuccessAt: iso(this.lastSuccessAt),
      lastAttemptAt: iso(this.lastAttemptAt),
      lastChangeAt: iso(this.lastChangeAt),
      nextSyncAt: this.timer && this.lastAttemptAt ? iso(this.lastAttemptAt + this.opts.intervalSeconds * 1000) : null,
      lastError: this.lastError,
      consecutiveFailures: this.consecutiveFailures,
      serverTime: new Date(now).toISOString(),
    };
  }
}

const GLOBAL_KEY = Symbol.for("ndc-explorer.sync-manager");
type GlobalWithSync = typeof globalThis & { [GLOBAL_KEY]?: SyncManager | { error: string } };

/** Process-wide singleton (survives dev hot reloads). Starts background sync on first use. */
export function getSyncManager(): SyncManager {
  const g = globalThis as GlobalWithSync;
  const existing = g[GLOBAL_KEY];
  if (existing instanceof SyncManager) return existing;
  const cfg = loadConfig();
  const mgr = new SyncManager({
    source: createSource(cfg),
    sourceLabel: describeSource(cfg),
    intervalSeconds: cfg.intervalSeconds,
    staleAfterSeconds: cfg.staleAfterSeconds,
  });
  g[GLOBAL_KEY] = mgr;
  mgr.start();
  return mgr;
}
