import { connection, type NextRequest } from "next/server";
import { getSyncManager } from "@/server/sync";

/** Read-only dataset endpoint. Supports ETag / If-None-Match so unchanged data is not re-sent. */
export async function GET(request: NextRequest) {
  await connection();
  let mgr;
  try {
    mgr = getSyncManager();
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Configuration error" }, { status: 500 });
  }
  const ds = await mgr.getDataset();
  const status = mgr.status();
  if (!ds) {
    return Response.json(
      { error: status.lastError ?? "Data is not available yet.", status },
      { status: 503, headers: { "cache-control": "no-store", "retry-after": "10" } },
    );
  }
  const etag = `"${ds.version}"`;
  const headers = { etag, "cache-control": "private, no-cache", "x-dataset-version": ds.version };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return Response.json(ds, { headers });
}
