/**
 * Build-time deployment mode.
 *
 * - Server mode (default): Next.js server syncs the workbook and serves /api/*.
 * - Static mode (`npm run build:static`): a static export for GitHub Pages. There is no server; the
 *   browser loads an encrypted snapshot published by a scheduled GitHub Action and decrypts it with
 *   the site password.
 */
export const STATIC_MODE = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/**
 * Link to a supplier page. Static exports cannot serve unknown dynamic routes (and supplier names
 * must not appear as public file paths), so static mode uses a query string.
 */
export function supplierHref(id: string, query?: string, staticMode = STATIC_MODE): string {
  const q = query?.replace(/^\?/, "") ?? "";
  const enc = encodeURIComponent(id);
  return staticMode ? `/supplier/?id=${enc}${q ? `&${q}` : ""}` : `/suppliers/${enc}${q ? `?${q}` : ""}`;
}

/** Supplier id shown by the current URL, if it is a supplier page. */
export function supplierIdFromLocation(pathname: string, search: URLSearchParams | null): string | null {
  if (pathname.startsWith("/suppliers/")) return decodeURIComponent(pathname.split("/")[2] ?? "") || null;
  if (pathname === "/supplier" || pathname === "/supplier/") return search?.get("id") || null;
  return null;
}
