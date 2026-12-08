"use client";

import { useSearchParams } from "next/navigation";
import { BarChart3, CircleCheck, Database, Download, ListChecks, LoaderCircle, ShieldAlert, TriangleAlert } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import type { Model } from "@/lib/client/data";
import { saveFile } from "@/lib/client/download";
import { enc, list, useSetParams } from "@/lib/client/url-state";
import { pct, summarize } from "@/lib/domain/metrics";
import {
  allDataWorkbook,
  DEFAULT_UPDATE_CRITERIA,
  exportFileName,
  itemsToUpdate,
  itemsToUpdateWorkbook,
  makeSelection,
  statisticsWorkbook,
  type ReportKind,
  type UpdateCriteria,
} from "@/lib/export/reports";
import { buildXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import { DataGate } from "@/components/shell/data-gate";
import { Button, Card, MultiSelect, PageHeader, Segmented } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

function Checkbox({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2 text-sm">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" />
      <span>
        <span className="text-text">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface px-3 py-2">
      <div className="truncate text-xs text-muted">{label}</div>
      <div className="text-lg font-semibold tabular-nums text-text">{value}</div>
    </div>
  );
}

function ReportCard({
  icon,
  title,
  description,
  children,
  footer,
  onDownload,
  busy,
  disabled,
  testId,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
  footer: ReactNode;
  onDownload: () => void;
  busy: boolean;
  disabled: boolean;
  testId: string;
}) {
  return (
    <Card className="flex min-w-0 flex-col p-5" data-testid={testId}>
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary-soft text-primary">{icon}</span>
        <h2 className="text-base font-semibold text-text">{title}</h2>
      </div>
      <p className="mt-2 text-sm text-muted">{description}</p>
      {children && <div className="mt-4 space-y-2.5">{children}</div>}
      <div className="mt-auto pt-5">
        <div className="mb-2 text-xs text-muted">{footer}</div>
        <Button variant="primary" className="w-full" onClick={onDownload} disabled={busy || disabled}>
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
          {busy ? "Preparing…" : "Download Excel"}
        </Button>
      </div>
    </Card>
  );
}

function ExportContent({ model }: { model: Model }) {
  const params = useSearchParams();
  const setParams = useSetParams();
  const picked = useMemo(() => list(params.get("s")).filter((id) => model.supplierById.has(id)), [params, model]);
  const scope: "all" | "pick" = picked.length || params.get("scope") === "pick" ? "pick" : "all";
  const sel = useMemo(() => makeSelection(model.ds, scope === "all" ? null : picked), [model, scope, picked]);
  const empty = scope === "pick" && picked.length === 0;

  const [criteria, setCriteria] = useState<UpdateCriteria>(DEFAULT_UPDATE_CRITERIA);
  const [perSupplier, setPerSupplier] = useState(true);
  const [busy, setBusy] = useState<ReportKind | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const summary = useMemo(() => summarize(sel.features), [sel]);
  const items = useMemo(() => itemsToUpdate(sel.features, criteria), [sel, criteria]);
  const defaultItems = useMemo(() => itemsToUpdate(sel.features), [sel]);
  const suppliersWithItems = useMemo(() => new Set(items.map((i) => i.feature.supplierId)).size, [items]);
  const noCriteria = !criteria.support && !criteria.ndc && !criteria.verification && !criteria.inferred;

  async function download(kind: ReportKind) {
    setBusy(kind);
    setMessage(null);
    try {
      const now = new Date();
      const spec =
        kind === "items-to-update"
          ? itemsToUpdateWorkbook(model.ds, sel, criteria, now)
          : kind === "all-data"
            ? allDataWorkbook(model.ds, sel, { perSupplier }, now)
            : statisticsWorkbook(model.ds, sel, now);
      const bytes = await buildXlsx(spec, now);
      const name = exportFileName(kind, sel, now);
      saveFile(bytes, name, XLSX_MIME);
      setMessage({ ok: true, text: `Downloaded ${name} (${spec.sheets.length} sheets).` });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "The file could not be created." });
    } finally {
      setBusy(null);
    }
  }

  const setCrit = (patch: Partial<UpdateCriteria>) => setCriteria((c) => ({ ...c, ...patch }));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Excel Export"
        title="Reports & Excel export"
        description="Download the items still to update, all workbook data, or a set of statistics as Excel files, for all suppliers, one supplier or any selection. Files are created in your browser from the data on this site."
      />

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-text">Suppliers</span>
          <Segmented
            label="Supplier scope"
            value={scope}
            onChange={(v) => setParams({ scope: v === "pick" ? "pick" : null, s: v === "all" ? null : enc(picked) })}
            options={[
              { value: "all", label: `All suppliers (${model.suppliers.length})` },
              { value: "pick", label: "Choose suppliers" },
            ]}
          />
          {scope === "pick" && (
            <>
              <MultiSelect
                label={`Selected (${picked.length})`}
                value={picked}
                onChange={(v) => setParams({ s: enc(v), scope: "pick" })}
                options={model.suppliers.map((s) => ({ value: s.id, label: s.name, count: model.summaryBySupplier.get(s.id)?.checks }))}
              />
              {picked.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setParams({ s: null, scope: "pick" })}>
                  Clear
                </Button>
              )}
            </>
          )}
        </div>
        {empty ? (
          <p className="text-sm text-muted">Choose one or more suppliers to export.</p>
        ) : (
          <>
            <p className="text-sm text-muted" data-testid="export-selection">
              {sel.all ? `All ${sel.suppliers.length} suppliers` : sel.suppliers.map((s) => s.name).join(", ")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label="Suppliers" value={sel.suppliers.length} />
              <Stat label="Checks" value={summary.checks} />
              <Stat label="Implementation coverage" value={summary.checks ? pct(summary.coverage) : "–"} />
              <Stat label="Items to update" value={defaultItems.length} />
              <Stat label="Supported gaps" value={summary.supportedGaps} />
              <Stat label="Needs verification" value={summary.needsVerification} />
            </div>
          </>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <ReportCard
          testId="report-items"
          icon={<ListChecks className="size-5" aria-hidden />}
          title="Items to update"
          description="Every check that still needs information, one sheet per supplier, with yellow columns to fill in and dropdowns with the workbook's values."
          footer={noCriteria ? "Choose at least one reason." : `${items.length} items across ${suppliersWithItems} supplier${suppliersWithItems === 1 ? "" : "s"}`}
          onDownload={() => download("items-to-update")}
          busy={busy === "items-to-update"}
          disabled={empty || noCriteria || busy !== null}
        >
          <Checkbox checked={criteria.support} onChange={(v) => setCrit({ support: v })} label="Supplier support is Unknown or blank" />
          <Checkbox checked={criteria.ndc} onChange={(v) => setCrit({ ndc: v })} label="NDC status is Unknown or blank" />
          <Checkbox checked={criteria.verification} onChange={(v) => setCrit({ verification: v })} label="Review says Needs verification" />
          <Checkbox checked={criteria.inferred} onChange={(v) => setCrit({ inferred: v })} label="Supplier support is Inferred" hint="Not confirmed by the supplier" />
        </ReportCard>

        <ReportCard
          testId="report-all"
          icon={<Database className="size-5" aria-hidden />}
          title="All data"
          description="Every check with all its columns exactly as written in the workbook, a suppliers sheet and, for all suppliers, the workbook's Overview."
          footer={`${sel.features.length} rows`}
          onDownload={() => download("all-data")}
          busy={busy === "all-data"}
          disabled={empty || busy !== null}
        >
          <Checkbox checked={perSupplier} onChange={setPerSupplier} label="Also one sheet per supplier" />
        </ReportCard>

        <ReportCard
          testId="report-stats"
          icon={<BarChart3 className="size-5" aria-hidden />}
          title="Statistics"
          description="Counts and percentages for the selection, labelled as workbook rules or derived figures."
          footer={sel.suppliers.length > 1 ? "Includes rankings across the selected suppliers" : "Select two or more suppliers to add rankings"}
          onDownload={() => download("statistics")}
          busy={busy === "statistics"}
          disabled={empty || busy !== null}
        >
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Summary{sel.all ? " with the official Overview figures checked" : " compared with all suppliers"}</li>
            <li>By supplier (with coverage rank) and by category</li>
            <li>Coverage and items-to-update matrices</li>
            <li>Supplier support vs NDC status</li>
            <li>Coverage of each feature, review flags</li>
            <li>Definitions of every figure</li>
          </ul>
        </ReportCard>
      </div>

      {message && (
        <p
          role="status"
          className={cn(
            "flex items-center gap-2 rounded-lg px-3 py-2 text-sm",
            message.ok ? "bg-[var(--s-implemented)] text-[var(--t-implemented)]" : "bg-[var(--s-not-implemented)] text-[var(--t-not-implemented)]",
          )}
        >
          {message.ok ? <CircleCheck className="size-4 shrink-0" aria-hidden /> : <TriangleAlert className="size-4 shrink-0" aria-hidden />}
          {message.text}
        </p>
      )}

      <p className="flex items-start gap-2 text-xs text-muted">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        Exported files contain the workbook data in readable form. Share them only with people who are allowed to see it.
      </p>
    </div>
  );
}

export function ExportView() {
  return <DataGate>{(model) => <ExportContent model={model} />}</DataGate>;
}
