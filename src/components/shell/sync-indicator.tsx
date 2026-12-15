"use client";

import Link from "next/link";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useRefresh, useSyncStatus } from "@/lib/client/data";
import type { SyncStatus } from "@/lib/domain/schema";
import { cn, formatDateTime, formatRelative } from "@/lib/utils";
import { STATIC_MODE } from "@/lib/runtime";
import { Button, Tip } from "@/components/ui/primitives";

const STATE: Record<SyncStatus["state"], { label: string; color: string }> = {
  initializing: { label: "Connecting", color: "var(--c-unknown)" },
  syncing: { label: "Synchronizing", color: "var(--primary)" },
  up_to_date: { label: "Up to date", color: "var(--c-implemented)" },
  stale: { label: "Stale data", color: "var(--c-partial)" },
  failed: { label: "Sync failed", color: "var(--c-not-implemented)" },
};

/** Re-renders every few seconds so relative times stay accurate. */
export function useNow(intervalMs = 5000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function SyncIndicator({ compact = false }: { compact?: boolean }) {
  const { data, isError } = useSyncStatus();
  const now = useNow();
  const state = isError ? "failed" : (data?.state ?? "initializing");
  const meta = STATE[state];
  const live = data?.live && !isError;
  const label = live ? "Live" : meta.label;
  const tip = data ? (
    <div className="space-y-0.5">
      <div className="font-semibold">{meta.label}</div>
      <div>Last successful sync: {formatRelative(data.lastSuccessAt, now)}</div>
      <div>Source: {data.source}</div>
      <div>
        {data.channel === "browser"
          ? `Re-read from the sheet every ${data.intervalSeconds}s while this page is open`
          : STATIC_MODE
            ? `Snapshot published about every ${Math.round(data.intervalSeconds / 60)} min; checked every minute`
            : `Auto-refresh every ${data.intervalSeconds}s`}
      </div>
      {data.lastError && <div className="text-red-300">Error: {data.lastError}</div>}
    </div>
  ) : isError ? (
    STATIC_MODE ? "The published snapshot could not be loaded." : "Cannot reach the server."
  ) : (
    "Connecting…"
  );
  return (
    <Tip content={tip} side="bottom">
      <Link
        href="/sync"
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-text hover:bg-surface-2"
        aria-label={`Synchronization: ${label}`}
      >
        <span className="relative flex size-2.5">
          {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: meta.color }} />}
          <span className="relative inline-flex size-2.5 rounded-full" style={{ background: live ? "var(--c-implemented)" : meta.color }} />
        </span>
        {!compact && <span>{label}</span>}
        {!compact && data?.lastSuccessAt && <span className="hidden text-subtle xl:inline">· {formatRelative(data.lastSuccessAt, now)}</span>}
      </Link>
    </Tip>
  );
}

export function RefreshButton() {
  const refresh = useRefresh();
  const status = useSyncStatus();
  const busy = refresh.isPending || status.data?.state === "syncing";
  const liveStatic = STATIC_MODE && status.data?.channel === "browser";
  return (
    <Tip
      content={
        STATIC_MODE && !liveStatic
          ? "Check for a newer published snapshot"
          : refresh.data?.throttled
            ? "Refreshed moments ago – try again in a few seconds"
            : "Re-read the Google Sheet now"
      }
      side="bottom"
    >
      <Button
        size="icon"
        variant="outline"
        onClick={() => refresh.mutate()}
        disabled={refresh.isPending}
        aria-label={STATIC_MODE && !liveStatic ? "Check for a newer snapshot" : "Refresh data from Google Sheets"}
      >
        <RefreshCw className={cn("size-4", busy && "animate-spin")} />
      </Button>
    </Tip>
  );
}

/** Banner shown whenever the visible data is not confirmed current. */
export function FreshnessBanner() {
  const { data } = useSyncStatus();
  const now = useNow();
  if (!data || !data.hasData) return null;
  if (data.state !== "failed" && !data.stale) return null;
  if (data.state === "syncing") {
    // Static mode right after unlocking: the snapshot is shown while the first live read runs.
    return (
      <div role="status" className="border-b border-border bg-surface-2 px-4 py-2 text-sm text-text sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-[1600px] items-start gap-2">
          <RefreshCw className="mt-0.5 size-4 shrink-0 animate-spin text-primary" aria-hidden />
          <p>
            <strong>Reading the latest data from the sheet…</strong> Until it finishes, the data shown is from{" "}
            <span title={formatDateTime(data.lastSuccessAt)}>{formatRelative(data.lastSuccessAt, now)}</span>.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div role="status" className="border-b border-border bg-[var(--s-partial)] px-4 py-2 text-sm text-text sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-[1600px] items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--c-partial)]" aria-hidden />
        <p>
          <strong>{data.state === "failed" ? "Synchronization failed." : "Data may be outdated."}</strong> Showing the last successfully retrieved data from{" "}
          <span title={formatDateTime(data.lastSuccessAt)}>{formatRelative(data.lastSuccessAt, now)}</span>. It is not confirmed to match the sheet.{" "}
          <Link href="/sync" className="font-medium underline underline-offset-2">
            Details
          </Link>
        </p>
      </div>
    </div>
  );
}
