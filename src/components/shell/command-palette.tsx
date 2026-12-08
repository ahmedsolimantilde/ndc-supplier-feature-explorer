"use client";

import { Command } from "cmdk";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Boxes, FileSpreadsheet, Layers, Search } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useModel } from "@/lib/client/data";
import { search } from "@/lib/domain/search";
import { NdcChip, SupportChip } from "@/components/status/status";
import { Kbd } from "@/components/ui/primitives";
import { NAV } from "./nav";
import { supplierHref } from "@/lib/runtime";

const itemCls =
  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-text aria-selected:bg-primary-soft aria-selected:text-text data-[selected=true]:bg-primary-soft";

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { model } = useModel();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const hits = useMemo(() => (model && dq.trim() ? search(model.searchIndex, dq, 80) : []), [model, dq]);

  const go = (href: string) => {
    onOpenChange(false);
    setQ("");
    router.push(href);
  };
  const inspect = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("inspect", id);
    go(`${pathname}?${next.toString()}`);
  };

  const suppliers = hits.filter((h) => h.type === "supplier");
  const areas = hits.filter((h) => h.type === "area");
  const features = hits.filter((h) => h.type === "feature");

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      shouldFilter={false}
      label="Global search"
      overlayClassName="fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px] animate-fade-in"
      contentClassName="fixed left-1/2 top-[10vh] z-[61] w-[min(680px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-surface shadow-float animate-pop-in"
    >
      <div className="flex items-center gap-2 border-b border-border px-4">
        <Search className="size-4 text-subtle" aria-hidden />
        <Command.Input
          value={q}
          onValueChange={setQ}
          placeholder="Search suppliers, areas, features, statuses, details, notes…"
          className="h-12 flex-1 bg-transparent text-sm text-text placeholder:text-subtle focus:outline-none"
        />
        <Kbd>Esc</Kbd>
      </div>
      <Command.List className="max-h-[60vh] overflow-y-auto p-2">
        {!model && <Command.Loading>Loading data…</Command.Loading>}
        {model && dq.trim() && hits.length === 0 && <Command.Empty className="px-3 py-8 text-center text-sm text-muted">No results for “{dq}”.</Command.Empty>}
        {!dq.trim() && (
          <Command.Group heading="Go to" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle">
            {NAV.map((n) => (
              <Command.Item key={n.href} value={n.href} onSelect={() => go(n.href)} className={itemCls}>
                <n.icon className="size-4 text-muted" aria-hidden />
                <span className="flex-1">{n.label}</span>
                <span className="hidden text-xs text-subtle sm:inline">{n.description}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {suppliers.length > 0 && (
          <Command.Group heading="Suppliers" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle">
            {suppliers.map((h) => (
              <Command.Item key={h.id} value={`s:${h.id}`} onSelect={() => go(supplierHref(h.id))} className={itemCls}>
                <Boxes className="size-4 text-primary" aria-hidden />
                <span className="flex-1">{h.label}</span>
                <span className="text-xs text-subtle">{h.sub}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {areas.length > 0 && (
          <Command.Group heading="Areas" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle">
            {areas.slice(0, 12).map((h) =>
              h.type === "area" ? (
                <Command.Item
                  key={h.id}
                  value={`a:${h.id}`}
                  onSelect={() => go(supplierHref(h.supplierId, `area=${encodeURIComponent(h.label)}`))}
                  className={itemCls}
                >
                  <Layers className="size-4 text-muted" aria-hidden />
                  <span className="flex-1">{h.label}</span>
                  <span className="text-xs text-subtle">{h.sub}</span>
                </Command.Item>
              ) : null,
            )}
          </Command.Group>
        )}
        {features.length > 0 && (
          <Command.Group heading={`Features (${features.length}${features.length >= 60 ? "+" : ""})`} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle">
            {features.map((h) =>
              h.type === "feature" ? (
                <Command.Item key={h.id} value={`f:${h.id}`} onSelect={() => inspect(h.id)} className={itemCls}>
                  <FileSpreadsheet className="size-4 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{h.label}</span>
                    <span className="block truncate text-xs text-subtle">
                      {h.sub}
                      {h.feature.details ? ` — ${h.feature.details}` : ""}
                    </span>
                  </span>
                  <span className="hidden shrink-0 items-center gap-1 sm:flex">
                    <SupportChip kind={h.feature.support.kind} raw={h.feature.support.raw} size="sm" />
                    <NdcChip kind={h.feature.ndc.kind} raw={h.feature.ndc.raw} size="sm" />
                  </span>
                </Command.Item>
              ) : null,
            )}
          </Command.Group>
        )}
      </Command.List>
      <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[11px] text-subtle">
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> navigate
        </span>
        <span>
          <Kbd>Enter</Kbd> open
        </span>
        <span className="ml-auto hidden sm:inline">Searches names, statuses, review flags, details and notes</span>
      </div>
    </Command.Dialog>
  );
}
