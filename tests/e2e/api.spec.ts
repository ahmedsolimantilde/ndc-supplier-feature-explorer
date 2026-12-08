import { expect, test } from "@playwright/test";

test.describe("API and security", () => {
  test("health and sync status report fixture data", async ({ request }) => {
    const health = await request.get("/api/health");
    expect(health.ok()).toBe(true);
    expect(await health.json()).toMatchObject({ ok: true, hasData: true });

    const status = await (await request.get("/api/sync")).json();
    expect(status).toMatchObject({ hasData: true, intervalSeconds: 2 });
    expect(status.source).toContain("Fixture");
  });

  test("dataset supports ETag revalidation", async ({ request }) => {
    const res = await request.get("/api/dataset");
    expect(res.status()).toBe(200);
    const etag = res.headers()["etag"];
    expect(etag).toBeTruthy();
    const ds = await res.json();
    expect(ds.suppliers).toHaveLength(4);
    expect(ds.features).toHaveLength(48);

    const again = await request.get("/api/dataset", { headers: { "if-none-match": etag } });
    expect(again.status()).toBe(304);
  });

  test("responses carry security headers and no framework banner", async ({ request }) => {
    const res = await request.get("/");
    const h = res.headers();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).toContain("connect-src 'self'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("manual refresh refuses cross-site requests", async ({ request }) => {
    const evil = await request.post("/api/sync", { headers: { origin: "https://evil.example" } });
    expect(evil.status()).toBe(403);
    const nullOrigin = await request.post("/api/sync", { headers: { origin: "null" } });
    expect(nullOrigin.status()).toBe(403);
    const ok = await request.post("/api/sync");
    expect(ok.status()).toBe(200);
  });

  test("the app exposes no write endpoints", async ({ request }) => {
    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      const res = await request.fetch("/api/dataset", { method });
      expect(res.status()).toBe(405);
    }
  });
});
