"use client";

/**
 * Static (GitHub Pages) mode: live reads of the link-shared sheet, made by the browser itself.
 *
 * The published snapshot is only as fresh as the last scheduled GitHub Action (GitHub often runs those
 * hours late). Once the site is unlocked, the decrypted snapshot tells this module which spreadsheet to
 * read; it then re-reads it with the same public CSV export the Action uses (no credentials, read-only,
 * Google allows these requests from any origin) and swaps the data in when the content changes.
 *
 * - One read covers every tab and takes a few seconds, so reads run back to back with a short pause,
 *   only while the page is visible. Failures back off and honour Retry-After; the snapshot stays shown.
 * - Nothing here is used in server mode, and the spreadsheet id never appears in the public bundle.
 */
import { buildDataset } from "@/lib/domain/parse";
import { DatasetSchema, type Dataset } from "@/lib/domain/schema";
// Isomorphic helpers: plain fetch, no Node APIs and no credentials.
import { FatalSourceError, HttpError } from "@/server/retry";
import { fetchPublicWorkbook, PUBLIC_SOURCE_LABEL } from "@/server/sources/public";

/** Pause between the end of one read and the start of the next. */
export const LIVE_INTERVAL_MS = 15_000;
/** Live data counts as stale when no read has succeeded for this long. */
export const LIVE_STALE_AFTER_SECONDS = 120;
const MAX_BACKOFF_MS = 5 * 60_000;
export const LIVE_SOURCE = "Google Sheets, read directly by this browser";

export interface LiveState {
  /** A read loop is running for the unlocked dataset. */
  active: boolean;
  /** Set when live reading cannot work at all (e.g. the sheet is no longer link-shared). */
  disabledReason: string | null;
  syncing: boolean;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastChangeAt: string | null;
  nextAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  version: string | null;
}

export interface LiveHooks {
  /** The dataset currently shown. */
  current: () => Pick<Dataset, "version" | "source"> | undefined;
  onData: (ds: Dataset) => void;
  onStatus: () => void;
}

const idle = (): LiveState => ({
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
});

let state: LiveState = idle();
let hooks: LiveHooks | null = null;
let sheetId: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let pausedWhileHidden = false;
/** Bumped on stop so a read that finishes after the site was locked is ignored. */
let generation = 0;

export function getLiveState(): LiveState {
  return state;
}

/** Live reads only reproduce the snapshot when it was made from the link-shared export as well. */
export function canReadLive(ds: Pick<Dataset, "source" | "spreadsheetId">): boolean {
  return Boolean(ds.spreadsheetId) && (ds.source === PUBLIC_SOURCE_LABEL || ds.source === LIVE_SOURCE);
}

/** Starts the loop for this spreadsheet (no-op if it is already running for it). */
export function ensureLiveSync(spreadsheetId: string, h: LiveHooks): void {
  if (typeof window === "undefined") return;
  hooks = h;
  if (state.active && sheetId === spreadsheetId) return;
  stopLiveSync();
  sheetId = spreadsheetId;
  state = { ...idle(), active: true };
  document.addEventListener("visibilitychange", onVisibility);
  schedule(0);
}

export function stopLiveSync(): void {
  generation++;
  if (timer) clearTimeout(timer);
  timer = null;
  inFlight = null;
  sheetId = null;
  pausedWhileHidden = false;
  if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
  const wasActive = state.active;
  state = idle();
  if (wasActive) hooks?.onStatus();
}

/** Reads the sheet now (or joins the read already in progress). */
export function readLiveNow(): Promise<void> {
  if (!state.active || state.disabledReason) return Promise.resolve();
  if (inFlight) return inFlight;
  return runOnce(true);
}

function publish() {
  hooks?.onStatus();
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  state = { ...state, nextAt: new Date(Date.now() + ms).toISOString() };
  timer = setTimeout(() => void runOnce(false), ms);
}

function onVisibility() {
  if (document.visibilityState !== "visible" || !state.active || !pausedWhileHidden || inFlight) return;
  pausedWhileHidden = false;
  schedule(0);
}

function describeError(err: unknown): string {
  if (err instanceof HttpError) {
    return err.status === 429 ? "Google Sheets asked to slow down (HTTP 429); retrying later." : `Google Sheets returned HTTP ${err.status}.`;
  }
  if (err instanceof TypeError) return "Could not reach Google Sheets from this browser (offline, or the request was blocked).";
  if (err instanceof Error && err.name === "AbortError") return "Reading the sheet timed out.";
  return err instanceof Error ? err.message : "Reading the sheet failed.";
}

function runOnce(manual: boolean): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const id = sheetId;
  if (!id || !hooks) return Promise.resolve();
  if (!manual && document.visibilityState === "hidden") {
    // Background tabs do not poll; the next read starts as soon as the page is visible again.
    pausedWhileHidden = true;
    state = { ...state, nextAt: null };
    publish();
    return Promise.resolve();
  }
  const gen = generation;
  state = { ...state, syncing: true, lastAttemptAt: new Date().toISOString() };
  publish();

  const run = (async () => {
    try {
      const raw = await fetchPublicWorkbook(id);
      const fetchedAt = new Date().toISOString();
      const ds = DatasetSchema.parse(buildDataset(raw, { fetchedAt, source: LIVE_SOURCE }));
      if (gen !== generation) return;
      const shown = hooks?.current();
      const changed = shown?.version !== ds.version;
      // Replace the snapshot once (so "fetched" times are right), then only when the content changes.
      if (changed || shown?.source !== LIVE_SOURCE) hooks?.onData(ds);
      state = {
        ...state,
        syncing: false,
        lastSuccessAt: fetchedAt,
        lastChangeAt: changed ? fetchedAt : state.lastChangeAt,
        lastError: null,
        consecutiveFailures: 0,
        version: ds.version,
      };
      schedule(LIVE_INTERVAL_MS);
    } catch (err) {
      if (gen !== generation) return;
      const failures = state.consecutiveFailures + 1;
      if (err instanceof FatalSourceError) {
        const reason = "Live reading is unavailable: the sheet is not shared as 'anyone with the link can view'. Showing the published snapshot.";
        state = { ...state, syncing: false, disabledReason: reason, lastError: reason, consecutiveFailures: failures, nextAt: null };
      } else {
        const retryAfter = err instanceof HttpError ? err.retryAfterMs : null;
        const backoff = LIVE_INTERVAL_MS * 2 ** Math.min(failures, 5);
        state = { ...state, syncing: false, lastError: describeError(err), consecutiveFailures: failures };
        schedule(Math.min(MAX_BACKOFF_MS, Math.max(backoff, retryAfter ?? 0)));
      }
    } finally {
      if (gen === generation) {
        inFlight = null;
        publish();
      }
    }
  })();
  inFlight = run;
  return run;
}
