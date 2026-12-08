"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { useTheme } from "next-themes";
import { ChevronDown, ChevronRight, Laptop, Menu, Moon, Network, Search, Sun, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useModel } from "@/lib/client/data";
import { cn } from "@/lib/utils";
import { Button, Kbd, Popover, SearchInput, Tip } from "@/components/ui/primitives";
import { NAV } from "./nav";
import { FreshnessBanner, RefreshButton, SyncIndicator } from "./sync-indicator";
import { CommandPalette } from "./command-palette";
import { LockButton } from "./password-gate";
import { COPYRIGHT_NOTICE } from "@/lib/brand";
import { FeatureInspector } from "./inspector";
import { supplierHref, supplierIdFromLocation } from "@/lib/runtime";

const PaletteCtx = createContext<{ open: () => void }>({ open: () => {} });
export const usePalette = () => useContext(PaletteCtx);

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-2">
      <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-400 to-indigo-600 text-white shadow-pop">
        <Network className="size-5" aria-hidden />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-white">NDC Coverage</span>
        <span className="block text-[11px] text-navy-text/80">Supplier Feature Explorer</span>
      </span>
    </Link>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const currentSupplier = supplierIdFromLocation(pathname, useSearchParams());
  const { model } = useModel();
  const [filter, setFilter] = useState("");
  const [showSuppliers, setShowSuppliers] = useState(true);
  const suppliers = useMemo(
    () => (model?.suppliers ?? []).filter((s) => s.name.toLowerCase().includes(filter.toLowerCase())),
    [model, filter],
  );
  return (
    <div className="flex h-full flex-col gap-4 bg-navy px-3 py-4 text-navy-text">
      <Brand />
      <nav aria-label="Main" className="space-y-0.5">
        {NAV.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                active ? "bg-white/10 font-medium text-white" : "text-navy-text hover:bg-white/5 hover:text-white",
              )}
            >
              <item.icon className={cn("size-4 shrink-0", active ? "text-indigo-300" : "opacity-70 group-hover:opacity-100")} aria-hidden />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="flex min-h-0 flex-1 flex-col border-t border-white/10 pt-3">
        <button
          onClick={() => setShowSuppliers((v) => !v)}
          className="flex items-center justify-between px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-navy-text/70 hover:text-white"
          aria-expanded={showSuppliers}
        >
          Suppliers {model && <span className="tabular-nums">({model.suppliers.length})</span>}
          <ChevronDown className={cn("size-3.5 transition-transform", !showSuppliers && "-rotate-90")} aria-hidden />
        </button>
        {showSuppliers && (
          <>
            <div className="px-1 pb-2">
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter suppliers"
                aria-label="Filter suppliers"
                className="h-8 w-full rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-white placeholder:text-navy-text/50 focus:border-indigo-400/60 focus:outline-none"
              />
            </div>
            <div className="min-h-0 flex-1 space-y-px overflow-y-auto pr-1">
              {suppliers.map((s) => {
                const sum = model!.summaryBySupplier.get(s.id)!;
                const href = supplierHref(s.id);
                const active = currentSupplier === s.id;
                return (
                  <Link
                    key={s.id}
                    href={href}
                    onClick={onNavigate}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-3 py-1.5 text-xs transition-colors",
                      active ? "bg-white/10 text-white" : "text-navy-text hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <span className="flex-1 truncate">{s.name}</span>
                    <span className="h-1 w-10 overflow-hidden rounded-full bg-white/10" aria-hidden>
                      <span className="block h-full rounded-full bg-emerald-400" style={{ width: `${sum.coverage * 100}%` }} />
                    </span>
                    <span className="w-8 text-right tabular-nums text-navy-text/70">{Math.round(sum.coverage * 100)}%</span>
                  </Link>
                );
              })}
              {model && suppliers.length === 0 && <p className="px-3 py-2 text-xs text-navy-text/60">No match</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard hydration guard for next-themes
  useEffect(() => setMounted(true), []);
  const order = ["light", "dark", "system"] as const;
  const current = mounted ? ((theme as (typeof order)[number]) ?? "system") : "system";
  const Icon = current === "light" ? Sun : current === "dark" ? Moon : Laptop;
  const next = order[(order.indexOf(current) + 1) % order.length];
  return (
    <Tip content={`Theme: ${current} (switch to ${next})`} side="bottom">
      <Button size="icon" variant="outline" onClick={() => setTheme(next)} aria-label={`Switch theme to ${next}`}>
        <Icon className="size-4" />
      </Button>
    </Tip>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const search = useSearchParams();
  const { model } = useModel();
  const crumbs: { href: string; label: string }[] = [{ href: "/", label: "NDC Platform" }];
  const nav = NAV.find((n) => n.href !== "/" && isActive(pathname, n.href));
  if (nav) crumbs.push({ href: nav.href, label: nav.label });
  const id = supplierIdFromLocation(pathname, search);
  if (id) {
    crumbs.push({ href: "/explorer", label: "Suppliers" });
    crumbs.push({ href: supplierHref(id), label: model?.supplierById.get(id)?.name ?? id });
  }
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1 text-sm md:flex">
      {crumbs.map((c, i) => (
        <span key={c.href + i} className="flex min-w-0 items-center gap-1">
          {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-subtle" aria-hidden />}
          {i === crumbs.length - 1 ? (
            <span className="truncate font-medium text-text" aria-current="page">
              {c.label}
            </span>
          ) : (
            <Link href={c.href} className="truncate text-muted hover:text-text">
              {c.label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}

function SupplierQuickSelect() {
  const { model } = useModel();
  const router = useRouter();
  const [q, setQ] = useState("");
  const list = (model?.suppliers ?? []).filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover
      align="end"
      className="w-72"
      trigger={
        <Button variant="outline" className="hidden sm:inline-flex" aria-label="Jump to supplier">
          Supplier <ChevronDown className="size-3.5 opacity-60" aria-hidden />
        </Button>
      }
    >
      <SearchInput value={q} onChange={setQ} placeholder="Find supplier…" autoFocus />
      <div className="relative mt-2 max-h-80 overflow-auto">
        {list.map((s) => {
          const sum = model!.summaryBySupplier.get(s.id)!;
          return (
            <button
              key={s.id}
              onClick={() => router.push(supplierHref(s.id))}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2"
            >
              <span className="flex-1 truncate">{s.name}</span>
              <span className="text-xs tabular-nums text-muted">{Math.round(sum.coverage * 100)}% impl.</span>
            </button>
          );
        })}
      </div>
    </Popover>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const palette = useMemo(() => ({ open: () => setPaletteOpen(true) }), []);
  const fullBleed = pathname === "/graph";

  return (
    <PaletteCtx.Provider value={palette}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 lg:block">
          <SidebarContent />
        </aside>
        <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/50 lg:hidden" />
            <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-[82vw] max-w-72 animate-slide-in-left shadow-float lg:hidden" aria-describedby={undefined}>
              <Dialog.Title className="sr-only">Navigation</Dialog.Title>
              <SidebarContent onNavigate={() => setMobileOpen(false)} />
              <Dialog.Close className="absolute right-3 top-4 rounded-lg p-1.5 text-navy-text hover:bg-white/10" aria-label="Close navigation">
                <X className="size-4" />
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 border-b border-border bg-bg/85 backdrop-blur-md">
            <div className="flex h-14 items-center gap-2 px-4 sm:px-6 lg:px-8">
              <Button size="icon" variant="ghost" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
                <Menu className="size-5" />
              </Button>
              <Breadcrumbs />
              <div className="flex-1" />
              <button
                onClick={() => setPaletteOpen(true)}
                className="flex h-9 w-9 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-sm text-subtle shadow-card hover:text-text sm:w-56 lg:w-72"
                aria-label="Search suppliers, features, notes"
              >
                <Search className="size-4 shrink-0" aria-hidden />
                <span className="hidden flex-1 text-left sm:inline">Search everything…</span>
                <span className="hidden sm:inline">
                  <Kbd>Ctrl K</Kbd>
                </span>
              </button>
              <SupplierQuickSelect />
              <SyncIndicator />
              <RefreshButton />
              <ThemeToggle />
              <LockButton />
            </div>
          </header>
          <FreshnessBanner />
          <main id="main" className={cn("w-full flex-1", fullBleed ? "" : "mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8")}>
            {children}
          </main>
          <footer className="border-t border-border px-4 py-4 text-center text-xs text-muted sm:px-6 lg:px-8">{COPYRIGHT_NOTICE}</footer>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <FeatureInspector />
    </PaletteCtx.Provider>
  );
}
