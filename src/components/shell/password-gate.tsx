"use client";

import { useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, LogOut, Network } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { WrongPasswordError } from "@/lib/crypto";
import { useDataset, useLiveSync } from "@/lib/client/data";
import { fetchMeta, forgetPassword, LockedError, loadSnapshot, storePassword } from "@/lib/client/static-data";
import { STATIC_MODE } from "@/lib/runtime";
import { COPYRIGHT_NOTICE } from "@/lib/brand";
import { Button, Card, Tip } from "@/components/ui/primitives";

/**
 * Static (GitHub Pages) mode only: the published snapshot is encrypted, so nothing is shown until the
 * site password decrypts it in the browser. Server mode renders children unchanged.
 */
export function PasswordGate({ children }: { children: ReactNode }) {
  if (!STATIC_MODE) return <>{children}</>;
  return <StaticGate>{children}</StaticGate>;
}

function StaticGate({ children }: { children: ReactNode }) {
  const query = useDataset();
  useLiveSync(query.data);
  const err = query.error;
  if (!query.data && (err instanceof LockedError || err instanceof WrongPasswordError)) {
    return <LockScreen savedPasswordRejected={err instanceof WrongPasswordError} />;
  }
  return <>{children}</>;
}

function LockScreen({ savedPasswordRejected }: { savedPasswordRejected: boolean }) {
  const qc = useQueryClient();
  const ids = { pw: useId(), remember: useId(), err: useId() };
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    savedPasswordRejected ? "The saved password no longer opens the published data. Enter the current password." : null,
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      const meta = await fetchMeta();
      const ds = await loadSnapshot(password, meta.version);
      storePassword(password, remember);
      qc.setQueryData(["dataset"], ds);
      void qc.invalidateQueries({ queryKey: ["sync-status"] });
    } catch (err) {
      setError(err instanceof WrongPasswordError ? "Incorrect password." : err instanceof Error ? err.message : "Could not open the data.");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-navy text-white">
            <Network className="size-5" aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-text">NDC Coverage</span>
            <span className="block text-xs text-muted">Supplier Feature Explorer</span>
          </span>
        </div>
        <h1 className="flex items-center gap-2 text-lg font-semibold text-text">
          <LockKeyhole className="size-4.5 text-primary" aria-hidden /> Password required
        </h1>
        <p className="mt-1 text-sm text-muted">The data on this site is encrypted. Enter the team password to open it in this browser.</p>
        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor={ids.pw} className="mb-1 block text-sm font-medium text-text">
              Password
            </label>
            <input
              id={ids.pw}
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? ids.err : undefined}
              className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <label htmlFor={ids.remember} className="flex items-center gap-2 text-sm text-muted">
            <input id={ids.remember} type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-[var(--primary)]" />
            Remember on this device
          </label>
          {error && (
            <p id={ids.err} role="alert" className="rounded-lg bg-[var(--s-not-implemented)] px-3 py-2 text-sm text-[var(--t-not-implemented)]">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy || !password}>
            {busy ? "Unlocking…" : "Unlock"}
          </Button>
        </form>
      </Card>
      <p className="text-xs text-muted">{COPYRIGHT_NOTICE}</p>
    </main>
  );
}

/** Header button (static mode only): forgets the saved password and drops the decrypted data. */
export function LockButton() {
  const qc = useQueryClient();
  if (!STATIC_MODE) return null;
  return (
    <Tip content="Lock: forget the password in this browser" side="bottom">
      <Button
        size="icon"
        variant="outline"
        aria-label="Lock the site"
        onClick={() => {
          forgetPassword();
          void qc.resetQueries({ queryKey: ["dataset"] });
        }}
      >
        <LogOut className="size-4" />
      </Button>
    </Tip>
  );
}
