import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for sensitive data at rest (health documents, measurements, payout details).
 * Layout: version(1) | iv(12) | tag(16) | ciphertext. Key: 32 bytes, base64, in FILE_ENCRYPTION_KEY.
 */
const VERSION = 1;

function key(): Buffer {
  const raw = process.env.FILE_ENCRYPTION_KEY;
  if (!raw) throw new Error("FILE_ENCRYPTION_KEY is not set.");
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("FILE_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  return k;
}

export function encrypt(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
}

export function decrypt(blob: Buffer): Buffer {
  if (blob[0] !== VERSION) throw new Error("Unknown encryption version.");
  const decipher = createDecipheriv("aes-256-gcm", key(), blob.subarray(1, 13));
  decipher.setAuthTag(blob.subarray(13, 29));
  return Buffer.concat([decipher.update(blob.subarray(29)), decipher.final()]);
}

export const encryptJson = (value: unknown) => encrypt(Buffer.from(JSON.stringify(value)));
export const decryptJson = <T>(blob: Buffer): T => JSON.parse(decrypt(blob).toString("utf8")) as T;
