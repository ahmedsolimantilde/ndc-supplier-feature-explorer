import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional HTTP Basic authentication. Disabled unless BASIC_AUTH_USER and BASIC_AUTH_PASSWORD are set.
 * This is the single hook point for adding SSO later (e.g. verifying an identity-proxy header).
 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function checkBasicAuth(header: string | null, user: string, password: string): boolean {
  if (!header?.startsWith("Basic ")) return false;
  try {
    const decoded = atob(header.slice(6));
    const i = decoded.indexOf(":");
    if (i < 0) return false;
    return safeEqual(decoded.slice(0, i), user) && safeEqual(decoded.slice(i + 1), password);
  } catch {
    return false;
  }
}

export function proxy(request: NextRequest) {
  const user = process.env.BASIC_AUTH_USER;
  const password = process.env.BASIC_AUTH_PASSWORD;
  if (!user || !password) return NextResponse.next();
  if (checkBasicAuth(request.headers.get("authorization"), user, password)) return NextResponse.next();
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="NDC Supplier Feature Explorer", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!api/health|_next/static|_next/image|favicon.ico).*)"],
};
