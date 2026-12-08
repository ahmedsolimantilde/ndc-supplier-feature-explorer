import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson, KDF_ITERATIONS, WrongPasswordError, type EncryptedPayload } from "@/lib/crypto";
import { statusFromMeta } from "@/lib/client/static-data";
import { supplierHref, supplierIdFromLocation } from "@/lib/runtime";

// Low iteration count keeps the tests fast; production uses KDF_ITERATIONS.
const IT = 1_000;
const sample = { suppliers: [{ id: "auroraair", name: "AuroraAir" }], note: "Supported – gap ✓" };

describe("snapshot encryption", () => {
  it("round-trips JSON with the right password", async () => {
    const payload = await encryptJson(sample, "correct horse", IT);
    expect(payload).toMatchObject({ format: "ndc-explorer-encrypted", version: 1, cipher: "AES-256-GCM", kdf: "PBKDF2-SHA256", iterations: IT });
    await expect(decryptJson(payload, "correct horse")).resolves.toEqual(sample);
  });

  it("does not leak plaintext and uses a fresh salt and IV each time", async () => {
    const a = await encryptJson(sample, "pw-123456", IT);
    const b = await encryptJson(sample, "pw-123456", IT);
    expect(JSON.stringify(a)).not.toContain("AuroraAir");
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
  });

  it("rejects a wrong password and a tampered file", async () => {
    const payload = await encryptJson(sample, "pw-123456", IT);
    await expect(decryptJson(payload, "pw-654321")).rejects.toBeInstanceOf(WrongPasswordError);
    const flipped = payload.data[5] === "A" ? "B" : "A";
    const tampered: EncryptedPayload = { ...payload, data: payload.data.slice(0, 5) + flipped + payload.data.slice(6) };
    await expect(decryptJson(tampered, "pw-123456")).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it("refuses unknown formats and empty passwords", async () => {
    await expect(decryptJson({ format: "other" } as unknown as EncryptedPayload, "x")).rejects.toThrow(/Unsupported/);
    await expect(encryptJson(sample, "", IT)).rejects.toThrow(/password/);
  });

  it("uses a strong default key-derivation cost", () => {
    expect(KDF_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });
});

describe("supplier links", () => {
  it("uses path segments on the server and a query string in the static build", () => {
    expect(supplierHref("auroraair", undefined, false)).toBe("/suppliers/auroraair");
    expect(supplierHref("auroraair", "ndc=implemented", false)).toBe("/suppliers/auroraair?ndc=implemented");
    expect(supplierHref("auroraair", undefined, true)).toBe("/supplier/?id=auroraair");
    expect(supplierHref("auroraair", "?area=Shopping", true)).toBe("/supplier/?id=auroraair&area=Shopping");
    expect(supplierHref("a b/c", undefined, true)).toBe("/supplier/?id=a%20b%2Fc");
  });

  it("reads the supplier id back from either URL form", () => {
    expect(supplierIdFromLocation("/suppliers/auroraair", null)).toBe("auroraair");
    expect(supplierIdFromLocation("/supplier/", new URLSearchParams("id=auroraair&ndc=partial"))).toBe("auroraair");
    expect(supplierIdFromLocation("/supplier", new URLSearchParams("id=x"))).toBe("x");
    expect(supplierIdFromLocation("/explorer", new URLSearchParams("id=x"))).toBeNull();
    expect(supplierIdFromLocation("/supplier/", new URLSearchParams())).toBeNull();
  });
});

describe("published snapshot status", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  it("is up to date (but never 'live') within the window", () => {
    const st = statusFromMeta({ version: "v1", fetchedAt: "2026-12-08T11:50:00Z", intervalMinutes: 10 }, now);
    expect(st).toMatchObject({ state: "up_to_date", live: false, stale: false, version: "v1", intervalSeconds: 600, staleAfterSeconds: 3600 });
  });

  it("becomes stale when publishing stops", () => {
    const st = statusFromMeta({ version: "v1", fetchedAt: "2026-12-08T10:30:00Z", intervalMinutes: 10 }, now);
    expect(st).toMatchObject({ state: "stale", stale: true });
    expect(statusFromMeta({ version: "v1", fetchedAt: "not a date", intervalMinutes: 10 }, now).stale).toBe(true);
  });

  it("scales the stale window with long schedules", () => {
    expect(statusFromMeta({ version: "v1", fetchedAt: "2026-12-08T11:00:00Z", intervalMinutes: 60 }, now).staleAfterSeconds).toBe(10_800);
  });
});
