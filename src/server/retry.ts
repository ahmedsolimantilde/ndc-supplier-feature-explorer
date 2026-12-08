export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Non-retryable configuration/permission problems. */
export class FatalSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FatalSourceError";
  }
}

export function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

export function isRetryable(err: unknown): boolean {
  if (err instanceof FatalSourceError) return false;
  if (err instanceof HttpError) return err.status === 429 || err.status === 408 || err.status >= 500;
  return true; // network errors, timeouts
}

export interface RetryOptions {
  retries?: number;
  baseMs?: number;
  maxMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

/** Exponential backoff with full jitter; honours Retry-After on 429/503. */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { retries = 3, baseMs = 500, maxMs = 15_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), random = Math.random } = opts;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !isRetryable(err)) break;
      const backoff = Math.min(maxMs, baseMs * 2 ** attempt);
      const jittered = Math.round(backoff / 2 + random() * (backoff / 2));
      const retryAfter = err instanceof HttpError ? err.retryAfterMs : null;
      await sleep(Math.min(maxMs, Math.max(jittered, retryAfter ?? 0)));
    }
  }
  throw lastErr;
}

/** fetch with a timeout that converts non-2xx responses into HttpError. */
export async function fetchOk(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store", redirect: "follow" });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new HttpError(
        `HTTP ${res.status} from ${new URL(url).host}${body ? `: ${body.slice(0, 200)}` : ""}`,
        res.status,
        parseRetryAfter(res.headers.get("retry-after")),
      );
    }
    return res;
  } finally {
    clearTimeout(t);
  }
}
