/**
 * Password-based encryption of the published snapshot (static / GitHub Pages mode).
 *
 * gzip → AES-256-GCM, key derived with PBKDF2-SHA256 (600k iterations, random salt). Uses only Web
 * Crypto and CompressionStream, so the same code runs in Node (publishing) and the browser (reading).
 * Security depends on the password: anyone can download the encrypted file and guess offline.
 */
export const KDF_ITERATIONS = 600_000;

export interface EncryptedPayload {
  format: "ndc-explorer-encrypted";
  version: 1;
  cipher: "AES-256-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  compression: "gzip";
  salt: string;
  iv: string;
  data: string;
}

export class WrongPasswordError extends Error {
  constructor() {
    super("Incorrect password.");
    this.name = "WrongPasswordError";
  }
}

const subtle = () => globalThis.crypto.subtle;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function transform(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number, usage: KeyUsage): Promise<CryptoKey> {
  const base = await subtle().importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
}

export async function encryptJson(value: unknown, password: string, iterations = KDF_ITERATIONS): Promise<EncryptedPayload> {
  if (!password) throw new Error("A password is required.");
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const compressed = await transform(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream("gzip"));
  const key = await deriveKey(password, salt, iterations, "encrypt");
  const cipher = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, compressed));
  return {
    format: "ndc-explorer-encrypted",
    version: 1,
    cipher: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations,
    compression: "gzip",
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(cipher),
  };
}

export async function decryptJson<T = unknown>(payload: EncryptedPayload, password: string): Promise<T> {
  if (payload?.format !== "ndc-explorer-encrypted" || payload.version !== 1 || payload.cipher !== "AES-256-GCM") {
    throw new Error("Unsupported snapshot format.");
  }
  const key = await deriveKey(password, fromBase64(payload.salt), payload.iterations, "decrypt");
  let compressed: Uint8Array<ArrayBuffer>;
  try {
    compressed = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: fromBase64(payload.iv) }, key, fromBase64(payload.data)));
  } catch {
    // AES-GCM authentication fails for a wrong password (or a tampered file).
    throw new WrongPasswordError();
  }
  const json = new TextDecoder().decode(await transform(compressed, new DecompressionStream("gzip")));
  return JSON.parse(json) as T;
}
