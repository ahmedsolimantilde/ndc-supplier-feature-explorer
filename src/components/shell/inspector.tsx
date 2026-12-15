"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { Check, ChevronRight, Copy, ExternalLink, FileSpreadsheet, Info, TriangleAlert, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useModel, type Model } from "@/lib/client/data";
import { useInspector } from "@/lib/client/url-state";
import type { Feature } from "@/lib/domain/schema";
import { isSupportPositive, norm } from "@/lib/domain/status";
import { NdcChip, ReviewBadge, SupportChip } from "@/components/status/status";
import { Button } from "@/components/ui/primitives";
import { supplierHref } from "@/lib/runtime";

/** Renders text preserving line breaks and turning URLs into safe links. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  );
}

function definitionFor(model: Model, ...terms: string[]): string | null {
  const defs = model.ds.overview?.definitions ?? [];
  for (const t of terms) {
    const d = defs.find((x) => norm(x.term) === norm(t));
    if (d) return d.definition;
  }
  return null;
}

/** Derived observations about a feature (clearly labelled as derived in the UI). */
export function observations(f: Feature): { tone: "warn" | "info"; text: string }[] {
  const out: { tone: "warn" | "info"; text: string }[] = [];
  const pos = isSupportPositive(f.support.kind);
  const how = f.support.kind === "inferred" ? "Supplier support is inferred" : "Supplier supports this";
  if (pos && f.ndc.kind === "not_implemented") out.push({ tone: "warn", text: `${how}, but NDC has not implemented it.` });
  if (pos && f.ndc.kind === "partial") out.push({ tone: "warn", text: `${how}, but NDC has only partially implemented it.` });
  if (pos && f.ndc.kind === "unsupported") out.push({ tone: "info", text: `${how}, but its NDC status is Unsupported.` });
  if (f.ndc.kind === "implemented" && (f.support.kind === "unknown" || f.support.kind === "unspecified"))
    out.push({ tone: "info", text: "NDC implements this while supplier support is not established in the workbook." });
  if (f.support.kind === "supported" && f.ndc.kind === "unknown") out.push({ tone: "info", text: "Supplier supports this; NDC implementation status is unknown." });
  if (f.support.kind === "unsupported" && (f.ndc.kind === "implemented" || f.ndc.kind === "partial"))
    out.push({ tone: "warn", text: "Possible inconsistency: marked unsupported by supplier but implemented in NDC." });
  return out;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-start gap-3 border-b border-border py-2.5 last:border-0">
      <dt className="pt-0.5 text-xs font-medium text-muted">{label}</dt>
      <dd className="min-w-0 text-sm text-text">{children}</dd>
    </div>
  );
}

function InspectorBody({ f, model, onSelect }: { f: Feature; model: Model; onSelect: (id: string) => void }) {
  const supplier = model.supplierById.get(f.supplierId);
  const supportDef = definitionFor(model, f.support.raw);
  const ndcDef = definitionFor(model, f.ndc.raw);
  const reviewDef = f.review.raw ? definitionFor(model, f.review.raw, `Supported ${f.review.raw}`) : null;
  const obs = observations(f);
  const others = [...(model.matrix.get(f.key)?.values() ?? [])].filter((o) => o.id !== f.id);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-5 p-5">
      <section aria-label="Status">
        <dl className="rounded-xl border border-border bg-surface px-4">
          <Field label="Supplier">
            <Link href={supplierHref(f.supplierId)} className="font-medium text-primary hover:underline">
              {f.supplierName}
            </Link>
          </Field>
          <Field label="Area">{f.area}</Field>
          <Field label="Feature">
            <span className="font-medium">{f.name}</span>
          </Field>
          <Field label="Supplier support">
            <div className="space-y-1">
              <SupportChip kind={f.support.kind} raw={f.support.raw} />
              {supportDef && <p className="text-xs text-muted">{supportDef}</p>}
            </div>
          </Field>
          <Field label="NDC status">
            <div className="space-y-1">
              <NdcChip kind={f.ndc.kind} raw={f.ndc.raw} />
              {ndcDef && <p className="text-xs text-muted">{ndcDef}</p>}
            </div>
          </Field>
          <Field label="Review">
            {f.review.raw ? (
              <div className="space-y-1">
                <ReviewBadge kind={f.review.kind} raw={f.review.raw} />
                {reviewDef && <p className="text-xs text-muted">{reviewDef}</p>}
              </div>
            ) : (
              <span className="text-xs text-subtle">No review flag</span>
            )}
          </Field>
        </dl>
      </section>

      <section aria-labelledby="insp-details">
        <h3 id="insp-details" className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">
          Details, limitations & notes
        </h3>
        {f.details ? (
          <div className="rounded-xl border border-border bg-surface-2/60 p-4">
            <RichText text={f.details} />
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border-strong p-4 text-sm text-muted">
            No details recorded in the workbook for this feature. This means the information is unavailable — it does not mean the feature is unsupported.
          </p>
        )}
        {Object.entries(f.extra).length > 0 && (
          <dl className="mt-3 rounded-xl border border-border px-4">
            {Object.entries(f.extra).map(([k, v]) => (
              <Field key={k} label={k}>
                <RichText text={v} />
              </Field>
            ))}
          </dl>
        )}
      </section>

      {obs.length > 0 && (
        <section aria-labelledby="insp-obs">
          <h3 id="insp-obs" className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-subtle">
            Gap analysis
            <span className="rounded-md border border-dashed border-border-strong px-1.5 py-px text-[10px] normal-case tracking-normal">derived</span>
          </h3>
          <ul className="space-y-2">
            {obs.map((o) => (
              <li
                key={o.text}
                className="flex items-start gap-2 rounded-lg p-3 text-sm"
                style={{ background: o.tone === "warn" ? "var(--s-partial)" : "var(--s-supported)" }}
              >
                {o.tone === "warn" ? (
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--c-partial)]" aria-hidden />
                ) : (
                  <Info className="mt-0.5 size-4 shrink-0 text-[var(--c-supported)]" aria-hidden />
                )}
                {o.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {supplier && supplier.notes.length > 0 && (
        <section aria-labelledby="insp-snotes">
          <h3 id="insp-snotes" className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">
            Supplier notes
          </h3>
          {supplier.notes.map((n) => (
            <div key={n.cell} className="rounded-xl border border-border bg-surface-2/60 p-3 text-sm">
              <RichText text={n.text} />
              <p className="mt-1 text-[11px] text-subtle">Cell {n.cell}</p>
            </div>
          ))}
        </section>
      )}

      {others.length > 0 && (
        <section aria-labelledby="insp-others">
          <h3 id="insp-others" className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">
            Same feature at other suppliers ({others.length})
          </h3>
          <div className="max-h-64 overflow-y-auto rounded-xl border border-border">
            {others.map((o) => (
              <button
                key={o.id}
                onClick={() => onSelect(o.id)}
                className="flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-sm last:border-0 hover:bg-surface-2"
              >
                <span className="flex-1 truncate">{o.supplierName}</span>
                <SupportChip kind={o.support.kind} raw={o.support.raw} size="sm" />
                <NdcChip kind={o.ndc.kind} raw={o.ndc.raw} size="sm" />
              </button>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="insp-source" className="rounded-xl border border-border bg-surface-2/60 p-4">
        <h3 id="insp-source" className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-subtle">
          <FileSpreadsheet className="size-3.5" aria-hidden /> Source reference
        </h3>
        <p className="text-sm text-text">
          Worksheet <span className="font-mono text-xs">{f.sheetTitle}</span> · row <span className="font-mono text-xs">{f.row}</span>
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={f.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-fg hover:opacity-90">
            Open row in Google Sheets <ExternalLink className="size-3.5" aria-hidden />
          </a>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard?.writeText(window.location.href);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy link"}
          </Button>
        </div>
      </section>
    </div>
  );
}

export function FeatureInspector() {
  const { id, open, close } = useInspector();
  const { model } = useModel();
  const f = id && model ? model.featureById.get(id) : undefined;
  const isOpen = Boolean(id);
  return (
    <Dialog.Root open={isOpen} onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/30 md:bg-black/20" />
        <Dialog.Content
          className="fixed inset-y-0 right-0 z-50 flex w-full animate-slide-in-right flex-col border-l border-border bg-bg shadow-float outline-none sm:w-[480px]"
          aria-describedby={undefined}
        >
          <div className="flex items-start gap-3 border-b border-border bg-surface px-5 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 text-xs text-muted">
                <span className="truncate">{f?.supplierName ?? "Feature"}</span>
                {f && <ChevronRight className="size-3" aria-hidden />}
                {f && <span className="truncate">{f.area}</span>}
              </div>
              <Dialog.Title className="mt-0.5 truncate text-lg font-semibold tracking-tight text-text">{f?.name ?? (model ? "Feature not found" : "Loading…")}</Dialog.Title>
            </div>
            <Dialog.Close className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-text" aria-label="Close inspector (Esc)" title="Close (Esc)">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {f && model ? (
              <InspectorBody f={f} model={model} onSelect={open} />
            ) : model ? (
              <p className="p-5 text-sm text-muted">
                No feature with reference <code className="font-mono">{id}</code> exists in the current data. It may have been moved or removed in the sheet.
              </p>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
