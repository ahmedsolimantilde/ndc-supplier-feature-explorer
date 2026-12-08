/** Starts background synchronisation as soon as the Node.js server boots (not during builds). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  try {
    const { getSyncManager } = await import("./server/sync");
    getSyncManager();
  } catch (err) {
    console.error("[sync] not started:", err instanceof Error ? err.message : err);
  }
}
