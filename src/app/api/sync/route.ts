import { connection } from "next/server";
import { getSyncManager } from "@/server/sync";

const noStore = { "cache-control": "no-store" };

function configError(err: unknown) {
  return Response.json({ error: err instanceof Error ? err.message : "Configuration error" }, { status: 500, headers: noStore });
}

/** No Origin header (same-origin GET-style tools, curl) is allowed; any other origin must match the host. */
function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false; // "null" or malformed origins
  }
}

/** Current synchronisation status (small payload, polled by clients). */
export async function GET() {
  await connection();
  try {
    return Response.json(getSyncManager().status(), { headers: noStore });
  } catch (err) {
    return configError(err);
  }
}

/** Manual refresh. Re-reads the spreadsheet (throttled server-side); never writes to it. */
export async function POST(request: Request) {
  await connection();
  // Same-origin check: refuse cross-site POSTs.
  if (!isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
    return Response.json({ error: "Cross-origin request refused." }, { status: 403, headers: noStore });
  }
  try {
    const mgr = getSyncManager();
    const { throttled } = await mgr.forceSync();
    return Response.json({ ...mgr.status(), throttled }, { headers: noStore });
  } catch (err) {
    return configError(err);
  }
}
