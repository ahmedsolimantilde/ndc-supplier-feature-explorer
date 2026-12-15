"use client";

import { decryptJson, type EncryptedPayload } from "@/lib/crypto";
import { DatasetSchema, type Dataset, type SyncStatus } from "@/lib/domain/schema";
import { BASE_PATH } from "@/lib/runtime";
import { getLiveState, LIVE_INTERVAL_MS, LIVE_SOURCE, LIVE_STALE_AFTER_SECONDS, type LiveState } from "./live-sync";

/** Public, non-sensitive snapshot metadata written next to the encrypted dataset. */
export interface SnapshotMeta {
  version: string;
  fetchedAt: string;
  intervalMinutes: number;
}

/** No password entered yet (or it was forgotten). */
export class LockedError extends Error {
  constructor() {
    super("Password required.");
    this.name = "LockedError";
  }
}

const STORAGE_KEY = "ndc-explorer.site-password";
const listeners = new Set<() => void>();

function read(store: "session" | "local"): string | null {
  try {
    return (store === "session" ? sessionStorage : localStorage).getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStoredPassword(): string | null {
  return read("session") ?? read("local");
}

/** Session-only by default; "remember" keeps it in this browser until the user locks the site. */
export function storePassword(password: string, remember: boolean): void {
  forgetPassword(false);
  try {
    (remember ? localStorage : sessionStorage).setItem(STORAGE_KEY, password);
  } catch {
    /* storage unavailable: password lives only in memory for this page */
    memoryPassword = password;
  }
  listeners.forEach((l) => l());
}

let memoryPassword: string | null = null;

export function forgetPassword(notify = true): void {
  memoryPassword = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  if (notify) listeners.forEach((l) => l());
}

export function subscribePassword(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const dataUrl = (file: string) => `${BASE_PATH}/data/${file}`;

export async function fetchMeta(): Promise<SnapshotMeta> {
  // GitHub Pages caches files for ~10 minutes; the query string bypasses stale copies.
  const res = await fetch(`${dataUrl("meta.json")}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`The published snapshot is not available yet (HTTP ${res.status}).`);
  lastMeta = (await res.json()) as SnapshotMeta;
  return lastMeta;
}

let lastMeta: SnapshotMeta | null = null;

/** Maps snapshot metadata onto the same status shape the server mode uses. */
export function statusFromMeta(meta: SnapshotMeta, now = Date.now()): SyncStatus {
  const intervalSeconds = Math.max(60, Math.round(meta.intervalMinutes * 60));
  // Scheduled GitHub Actions runs are often delayed, so allow at least an hour before calling it stale.
  const staleAfterSeconds = Math.max(intervalSeconds * 3, 3600);
  const fetched = Date.parse(meta.fetchedAt);
  const stale = !Number.isFinite(fetched) || now - fetched > staleAfterSeconds * 1000;
  return {
    state: stale ? "stale" : "up_to_date",
    live: false,
    stale,
    hasData: true,
    staleAfterSeconds,
    version: meta.version,
    source: `Published snapshot (GitHub Pages), refreshed about every ${meta.intervalMinutes} min`,
    intervalSeconds,
    lastSuccessAt: meta.fetchedAt,
    lastAttemptAt: meta.fetchedAt,
    lastChangeAt: null,
    nextSyncAt: Number.isFinite(fetched) ? new Date(fetched + intervalSeconds * 1000).toISOString() : null,
    lastError: null,
    consecutiveFailures: 0,
    serverTime: new Date(now).toISOString(),
    channel: "snapshot",
    snapshotAt: meta.fetchedAt,
  };
}

/**
 * Status shown in static mode: the browser's own live reads when they are the newest copy,
 * otherwise the published snapshot (marked as being checked while the first live read runs).
 */
export function combineStatus(meta: SnapshotMeta | null, live: LiveState, now = Date.now()): SyncStatus | null {
  const liveAt = live.lastSuccessAt ? Date.parse(live.lastSuccessAt) : Number.NaN;
  const snapAt = meta ? Date.parse(meta.fetchedAt) : Number.NaN;
  if (Number.isFinite(liveAt) && !(snapAt > liveAt)) {
    const intervalSeconds = Math.round(LIVE_INTERVAL_MS / 1000);
    const stale = now - liveAt > LIVE_STALE_AFTER_SECONDS * 1000;
    return {
      state: stale ? (live.syncing ? "syncing" : "stale") : "up_to_date",
      live: !stale && live.consecutiveFailures === 0,
      stale,
      hasData: true,
      staleAfterSeconds: LIVE_STALE_AFTER_SECONDS,
      version: live.version,
      source: `${LIVE_SOURCE} (every ${intervalSeconds}s while this page is open)`,
      intervalSeconds,
      lastSuccessAt: live.lastSuccessAt,
      lastAttemptAt: live.lastAttemptAt,
      lastChangeAt: live.lastChangeAt,
      nextSyncAt: live.nextAt,
      lastError: live.lastError,
      consecutiveFailures: live.consecutiveFailures,
      serverTime: new Date(now).toISOString(),
      channel: "browser",
      snapshotAt: meta?.fetchedAt ?? null,
    };
  }
  if (!meta) return null;
  const snapshot = statusFromMeta(meta, now);
  const firstRead = live.active && live.syncing && !live.lastSuccessAt;
  return {
    ...snapshot,
    state: firstRead && snapshot.stale ? "syncing" : snapshot.state,
    lastAttemptAt: live.lastAttemptAt ?? snapshot.lastAttemptAt,
    lastError: live.lastError,
    consecutiveFailures: live.consecutiveFailures,
  };
}

/** Current static-mode status without a network request (null until the snapshot metadata is known). */
export function currentStaticStatus(): SyncStatus | null {
  return combineStatus(lastMeta, getLiveState());
}

export async function fetchStaticStatus(): Promise<SyncStatus> {
  const meta = await fetchMeta();
  return combineStatus(meta, getLiveState()) ?? statusFromMeta(meta);
}

export async function loadSnapshot(password: string, version: string): Promise<Dataset> {
  const res = await fetch(`${dataUrl("dataset.enc.json")}?v=${encodeURIComponent(version)}`);
  if (!res.ok) throw new Error(`Could not download the snapshot (HTTP ${res.status}).`);
  const payload = (await res.json()) as EncryptedPayload;
  return DatasetSchema.parse(await decryptJson(payload, password));
}

export async function fetchStaticDataset(): Promise<Dataset> {
  const password = getStoredPassword() ?? memoryPassword;
  if (!password) throw new LockedError();
  const meta = await fetchMeta();
  return loadSnapshot(password, meta.version);
}
