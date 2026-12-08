"use client";

import { decryptJson, type EncryptedPayload } from "@/lib/crypto";
import { DatasetSchema, type Dataset, type SyncStatus } from "@/lib/domain/schema";
import { BASE_PATH } from "@/lib/runtime";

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
  return (await res.json()) as SnapshotMeta;
}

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
  };
}

export async function fetchStaticStatus(): Promise<SyncStatus> {
  return statusFromMeta(await fetchMeta());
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
