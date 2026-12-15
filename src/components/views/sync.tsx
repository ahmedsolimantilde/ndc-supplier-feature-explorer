"use client";

import { CircleCheck, CircleX, CircleDashed, ExternalLink, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import type { Model } from "@/lib/client/data";
import { useRefresh, useSyncStatus } from "@/lib/client/data";
import { overviewCoverage, reconcile } from "@/lib/domain/metrics";
import { DataGate } from "@/components/shell/data-gate";
import { useNow } from "@/components/shell/sync-indicator";
import { Button, Card, CardHeader, PageHeader, Segmented } from "@/components/ui/primitives";
import { cn, formatDateTime, formatRelative } from "@/lib/utils";
import { STATIC_MODE } from "@/lib/runtime";

const STATE_LABEL = { initializing: "Connecting", syncing: "Synchronizing", up_to_date: "Up to date", stale: "Stale data", failed: "Synchronization failed" } as const;

function SyncContent({ model }: { model: Model }) {
  const { data: st } = useSyncStatus();
  const refresh = useRefresh();
  const now = useNow(2000);
  const recon = useMemo(() => reconcile(model.ds), [model]);
  const coverage = useMemo(() => overviewCoverage(model.ds), [model]);
  const [show, setShow] = useState<"problems" | "all">("problems");
  const counts = { match: 0, mismatch: 0, not_reconciled: 0 };
  for (const r of recon) counts[r.status]++;
  const rows = show === "all" ? recon : recon.filter((r) => r.status !== "match");
  const issues = model.ds.issues;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Data Synchronization"
        title="Sync health & data accuracy"
        description={
          STATIC_MODE
            ? "Google Sheets is the single source of truth. Once unlocked, this browser re-reads the link-shared sheet every few seconds while the page is open; a scheduled GitHub Action also publishes an encrypted snapshot that is shown first and used if live reads fail. Every number written in the workbook is reconciled against the rows."
            : "Google Sheets is the single source of truth. The server re-reads it on an interval, keeps the last good copy if a read fails, and reconciles every number written in the workbook against the rows."
        }
        actions={
          <Button variant="primary" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
            <RefreshCw className={cn("size-4", refresh.isPending && "animate-spin")} /> {STATIC_MODE && st?.channel !== "browser" ? "Check for update" : "Refresh now"}
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <div className="text-xs font-medium text-muted">Status</div>
          <div className="mt-1 flex items-center gap-2 text-xl font-semibold text-text">
            <span
              className="size-3 rounded-full"
              style={{ background: st?.live ? "var(--c-implemented)" : st?.state === "failed" ? "var(--c-not-implemented)" : st?.state === "stale" ? "var(--c-partial)" : "var(--c-unknown)" }}
              aria-hidden
            />
            {st ? (st.live ? "Live" : STATE_LABEL[st.state]) : "…"}
          </div>
          <dl className="mt-4 space-y-1.5 text-sm">
            {[
              ...(STATIC_MODE && st?.channel !== "browser"
                ? [
                    ["Snapshot read from the sheet", st ? `${formatRelative(st.lastSuccessAt, now)} (${formatDateTime(st.lastSuccessAt)})` : "—"],
                    ["Publishing schedule", st ? `about every ${Math.round(st.intervalSeconds / 60)} min (GitHub may run it late)` : "—"],
                    ["Shown as stale after", st ? `${Math.round(st.staleAfterSeconds / 60)} min` : "—"],
                  ]
                : [
                    ["Last successful sync", st ? `${formatRelative(st.lastSuccessAt, now)} (${formatDateTime(st.lastSuccessAt)})` : "—"],
                    ["Last attempt", st ? formatDateTime(st.lastAttemptAt) : "—"],
                    ["Last data change", st ? formatDateTime(st.lastChangeAt) : "—"],
                    ["Next automatic sync", st?.nextSyncAt ? `in ~${Math.max(0, Math.round((Date.parse(st.nextSyncAt) - now) / 1000))}s` : "—"],
                    ["Interval", st ? `${st.intervalSeconds}s (stale after ${st.staleAfterSeconds}s)` : "—"],
                    ["Consecutive failures", st ? String(st.consecutiveFailures) : "—"],
                    ...(st?.channel === "browser"
                      ? [["Fallback snapshot read", st.snapshotAt ? `${formatRelative(st.snapshotAt, now)} (${formatDateTime(st.snapshotAt)})` : "—"]]
                      : []),
                  ]),
              ["Data version", model.ds.version],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right font-medium tabular-nums text-text">{v}</dd>
              </div>
            ))}
          </dl>
          {st?.lastError && <p className="mt-3 rounded-lg bg-[var(--s-not-implemented)] p-2 text-xs text-[var(--t-not-implemented)]">{st.lastError}</p>}
          {refresh.data?.throttled && <p className="mt-3 text-xs text-muted">A refresh ran moments ago; try again in a few seconds.</p>}
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-muted">Source</div>
          <div className="mt-1 text-base font-semibold text-text">{st?.source ?? model.ds.source}</div>
          <a href={model.ds.spreadsheetUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-primary hover:underline">
            {model.ds.spreadsheetTitle ?? "Open spreadsheet"} <ExternalLink className="size-3.5" aria-hidden />
          </a>
          <dl className="mt-4 space-y-1.5 text-sm">
            {[
              ["Worksheets discovered", model.ds.sheets.length],
              ["Supplier worksheets", model.ds.suppliers.length],
              ["Feature rows", model.ds.features.length],
              ["Categories", model.areas.length],
              ["Data fetched", formatDateTime(model.ds.fetchedAt)],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="font-medium tabular-nums text-text">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-muted">Read-only: this application never writes to the spreadsheet.</p>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-muted">Reconciliation with the workbook</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[var(--s-implemented)] p-3">
              <div className="text-2xl font-semibold tabular-nums text-[var(--t-implemented)]">{counts.match}</div>
              <div className="text-[11px] text-muted">match</div>
            </div>
            <div className="rounded-xl bg-[var(--s-not-implemented)] p-3">
              <div className="text-2xl font-semibold tabular-nums text-[var(--t-not-implemented)]">{counts.mismatch}</div>
              <div className="text-[11px] text-muted">mismatch</div>
            </div>
            <div className="rounded-xl bg-surface-2 p-3">
              <div className="text-2xl font-semibold tabular-nums text-text">{counts.not_reconciled}</div>
              <div className="text-[11px] text-muted">not checked</div>
            </div>
          </div>
          <p className="mt-3 text-xs text-muted">
            Every total on the Overview tab, every per-supplier Overview row and each tab&apos;s statistics block is recomputed from the feature rows using the same rules as the workbook formulas.
          </p>
          {(coverage.missingTabs.length > 0 || coverage.notInOverview.length > 0) && (
            <div className="mt-3 space-y-1 text-xs">
              {coverage.notInOverview.length > 0 && <p className="text-[var(--t-partial)]">Supplier tabs not yet on the Overview: {coverage.notInOverview.join(", ")}</p>}
              {coverage.missingTabs.length > 0 && <p className="text-[var(--t-not-implemented)]">Overview rows without a tab: {coverage.missingTabs.join(", ")}</p>}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Reconciliation details"
          description="Sheet value vs value recomputed by the app"
          actions={
            <Segmented
              label="Rows"
              value={show}
              onChange={setShow}
              options={[
                { value: "problems", label: `Problems (${counts.mismatch + counts.not_reconciled})` },
                { value: "all", label: `All (${recon.length})` },
              ]}
            />
          }
        />
        <div className="relative max-h-[420px] overflow-auto px-5 pb-4">
          {rows.length === 0 ? (
            <p className="flex items-center gap-2 py-4 text-sm text-[var(--t-implemented)]">
              <CircleCheck className="size-4" aria-hidden /> All {recon.length} workbook figures match the app&apos;s calculations.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
                <tr>
                  <th className="py-2 font-medium">Scope</th>
                  <th className="py-2 font-medium">Metric</th>
                  <th className="py-2 text-right font-medium">Sheet</th>
                  <th className="py-2 text-right font-medium">App</th>
                  <th className="py-2 pl-3 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="py-1.5 pr-2 text-muted">{r.scope}</td>
                    <td className="py-1.5 pr-2 text-text">{r.label}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.reported}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.computed ?? "—"}</td>
                    <td className="py-1.5 pl-3">
                      {r.status === "match" ? (
                        <CircleCheck className="size-4 text-[var(--c-implemented)]" aria-label="Match" />
                      ) : r.status === "mismatch" ? (
                        <CircleX className="size-4 text-[var(--c-not-implemented)]" aria-label="Mismatch" />
                      ) : (
                        <CircleDashed className="size-4 text-subtle" aria-label="Not reconciled" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Discovered worksheets" description="Tabs are discovered automatically from the workbook structure" />
          <div className="relative max-h-[420px] overflow-auto px-5 pb-4">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
                <tr>
                  <th className="py-2 font-medium">#</th>
                  <th className="py-2 font-medium">Worksheet</th>
                  <th className="py-2 font-medium">Detected as</th>
                  <th className="py-2 text-right font-medium">Rows</th>
                </tr>
              </thead>
              <tbody>
                {model.ds.sheets.map((s) => (
                  <tr key={s.title} className="border-t border-border">
                    <td className="py-1.5 tabular-nums text-subtle">{s.index + 1}</td>
                    <td className="py-1.5">
                      <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-text hover:text-primary hover:underline">
                        {s.title}
                      </a>
                    </td>
                    <td className="py-1.5 capitalize text-muted">{s.kind}</td>
                    <td className="py-1.5 text-right tabular-nums text-muted">{s.rowCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title={`Data quality notes (${issues.length})`} description="Inconsistencies are reported here – source values are never modified" />
          <div className="relative max-h-[420px] overflow-auto px-5 pb-4">
            {issues.length === 0 ? (
              <p className="flex items-center gap-2 py-4 text-sm text-[var(--t-implemented)]">
                <CircleCheck className="size-4" aria-hidden /> No structural issues found in the workbook.
              </p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {issues.map((i, n) => (
                  <li key={n} className="flex gap-2 border-t border-border pt-1.5">
                    <span className={cn("w-16 shrink-0 text-xs font-semibold uppercase", i.level === "error" ? "text-[var(--t-not-implemented)]" : i.level === "warning" ? "text-[var(--t-partial)]" : "text-subtle")}>
                      {i.level}
                    </span>
                    <span className="text-muted">
                      {i.sheet && (
                        <span className="font-medium text-text">
                          {i.sheet}
                          {i.row ? `!${i.row}` : ""}:{" "}
                        </span>
                      )}
                      {i.message}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

export function SyncView() {
  return <DataGate>{(model) => <SyncContent model={model} />}</DataGate>;
}
