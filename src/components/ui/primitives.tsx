"use client";

import * as RTooltip from "@radix-ui/react-tooltip";
import * as RPopover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/* ---------------------------------------------------------------- Button */

type Variant = "primary" | "secondary" | "ghost" | "outline";
const variants: Record<Variant, string> = {
  primary: "bg-primary text-primary-fg hover:opacity-90 shadow-card",
  secondary: "bg-surface-2 text-text hover:bg-surface-3",
  ghost: "text-muted hover:text-text hover:bg-surface-2",
  outline: "border border-border bg-surface text-text hover:bg-surface-2 shadow-card",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "icon" }>(
  function Button({ className, variant = "outline", size = "md", ...props }, ref) {
    return (
      <button
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 select-none",
          size === "sm" && "h-8 px-2.5 text-xs",
          size === "md" && "h-9 px-3 text-sm",
          size === "icon" && "h-9 w-9 text-sm",
          variants[variant],
          className,
        )}
        {...props}
      />
    );
  },
);

/* ------------------------------------------------------------------ Card */

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-border bg-surface shadow-card", className)} {...props} />;
}

export function CardHeader({ title, description, actions, className, icon }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-2", className)}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-text">
          {icon}
          {title}
        </h2>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* --------------------------------------------------------------- Tooltip */

export function Tip({ content, children, side = "top" }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  if (!content) return <>{children}</>;
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          className="z-[80] max-w-xs animate-fade-in rounded-lg bg-navy px-2.5 py-1.5 text-xs leading-relaxed text-white shadow-float"
        >
          {content}
          <RTooltip.Arrow className="fill-navy" />
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

/* --------------------------------------------------------------- Popover */

export function Popover({ trigger, children, align = "start", className }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" | "center"; className?: string }) {
  return (
    <RPopover.Root>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className={cn("z-[70] animate-pop-in rounded-xl border border-border bg-surface p-2 shadow-float outline-none", className)}
        >
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

/** Multi-select dropdown with checkmarks. */
export function MultiSelect<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { value: T; label: string; color?: string; count?: number }[];
  value: T[];
  onChange: (v: T[]) => void;
  className?: string;
}) {
  const active = value.length > 0;
  // The value usually lives in the URL, which updates asynchronously. Track the latest selection here so
  // quick successive clicks add up instead of each one starting from the same stale value.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const toggle = (v: T) => {
    const cur = latest.current;
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    latest.current = next;
    onChange(next);
  };
  return (
    <Popover
      className="w-64"
      trigger={
        <button
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors",
            active ? "border-primary/50 bg-primary-soft text-primary" : "border-border bg-surface text-text hover:bg-surface-2",
            className,
          )}
        >
          {label}
          {active && <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-fg">{value.length}</span>}
          <ChevronDown className="size-3.5 opacity-60" aria-hidden />
        </button>
      }
    >
      <div className="relative max-h-72 overflow-auto">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              role="menuitemcheckbox"
              aria-checked={on}
              onClick={() => toggle(o.value)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2"
            >
              <span className={cn("flex size-4 items-center justify-center rounded border", on ? "border-primary bg-primary text-primary-fg" : "border-border-strong")}>
                {on && <Check className="size-3" aria-hidden />}
              </span>
              {o.color && <span className="size-2.5 rounded-full" style={{ background: o.color }} aria-hidden />}
              <span className="flex-1 truncate">{o.label}</span>
              {o.count !== undefined && <span className="text-xs tabular-nums text-subtle">{o.count}</span>}
            </button>
          );
        })}
      </div>
      {active && (
        <button
          onClick={() => {
            latest.current = [];
            onChange([]);
          }}
          className="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-xs text-muted hover:bg-surface-2">
          Clear selection
        </button>
      )}
    </Popover>
  );
}

/* ----------------------------------------------------------------- Input */

export function SearchInput({ value, onChange, placeholder, className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean }) {
  return (
    <label className={cn("relative flex h-9 items-center", className)}>
      <span className="sr-only">{placeholder ?? "Search"}</span>
      <Search className="pointer-events-none absolute left-3 size-4 text-subtle" aria-hidden />
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-full w-full rounded-lg border border-border bg-surface pl-9 pr-8 text-sm text-text placeholder:text-subtle focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/20"
      />
      {value && (
        <button aria-label="Clear search" onClick={() => onChange("")} className="absolute right-2 rounded p-0.5 text-subtle hover:text-text">
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

/* ------------------------------------------------------------- Segmented */

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg border border-border bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
            value === o.value ? "bg-surface text-text shadow-card" : "text-muted hover:text-text",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Misc */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-surface-3/70", className)} aria-hidden />;
}

export function EmptyState({ icon, title, children, className }: { icon?: ReactNode; title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-12 text-center", className)}>
      {icon && <div className="mb-1 rounded-2xl bg-surface-2 p-3 text-subtle">{icon}</div>}
      <p className="text-sm font-semibold text-text">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">{children}</kbd>;
}

export function DerivedTag() {
  return (
    <Tip content="Derived metric: calculated by this app, not defined in the workbook.">
      <span className="rounded-md border border-dashed border-border-strong px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-subtle">Derived</span>
    </Tip>
  );
}

export function OfficialTag() {
  return (
    <Tip content="Official workbook metric: same rule as the workbook formulas, reconciled on every sync.">
      <span className="rounded-md bg-primary-soft px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-primary">Workbook</span>
    </Tip>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-medium uppercase tracking-wider text-primary">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
