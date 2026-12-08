import { connection } from "next/server";
import { getSyncManager } from "@/server/sync";

/** Liveness/readiness probe for containers and load balancers. Contains no business data. */
export async function GET() {
  await connection();
  try {
    const s = getSyncManager().status();
    return Response.json({ ok: true, state: s.state, hasData: s.hasData, stale: s.stale }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
