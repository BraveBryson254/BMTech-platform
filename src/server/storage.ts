import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import sharp from "sharp";
import { decrypt, encrypt } from "@/server/crypto";
import type { Sql } from "@/server/db";
import { UserError } from "@/server/errors";

/**
 * File storage. Two buckets:
 * - public: re-encoded product, store and service images, served from /media.
 * - private: identity, licence and health documents, AES-256-GCM encrypted, served only by
 *   authorised routes that log access. Never reachable by a public URL.
 * Backend: local disk (STORAGE_DIR) or Supabase Storage (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY).
 */

interface Backend {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(keys: string[]): Promise<void>;
}

const localRoot = () => process.env.STORAGE_DIR ?? ".data/storage";
function localPath(key: string) {
  const p = normalize(join(/*turbopackIgnore: true*/ localRoot(), key));
  if (!p.startsWith(normalize(localRoot()))) throw new Error("Invalid storage key.");
  return p;
}

const local: Backend = {
  async put(key, body) {
    const p = localPath(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  },
  async get(key) {
    try {
      return await readFile(localPath(key));
    } catch {
      return null;
    }
  },
  async remove(keys) {
    await Promise.all(keys.map((k) => rm(localPath(k), { force: true })));
  },
};

function supabase(url: string, serviceKey: string, bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "bmtech"): Backend {
  const base = `${url.replace(/\/$/, "")}/storage/v1/object`;
  // New-style keys (sb_secret_…) go in apikey only; the gateway swaps them for a JWT. Legacy JWT keys need both.
  const auth: Record<string, string> = serviceKey.startsWith("sb_")
    ? { apikey: serviceKey }
    : { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey };
  return {
    async put(key, body, contentType) {
      const res = await fetch(`${base}/${bucket}/${key}`, {
        method: "POST",
        headers: { ...auth, "Content-Type": contentType, "x-upsert": "true" },
        body: new Uint8Array(body),
      });
      if (!res.ok) throw new Error(`Storage upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    },
    async get(key) {
      const res = await fetch(`${base}/authenticated/${bucket}/${key}`, { headers: auth });
      if (res.status === 404 || res.status === 400) return null;
      if (!res.ok) throw new Error(`Storage read failed (${res.status}).`);
      return Buffer.from(await res.arrayBuffer());
    },
    async remove(keys) {
      const res = await fetch(`${base}/${bucket}`, {
        method: "DELETE",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: keys }),
      });
      if (!res.ok) throw new Error(`Storage delete failed (${res.status}).`);
    },
  };
}

const backend = (): Backend =>
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? supabase(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    : local;

/** Identify by content, never by file name or browser-supplied type. */
export function sniffType(buf: Buffer): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buf.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

export const IMAGE_WIDTHS = [320, 640, 1200] as const;
// Vercel caps a request body at 4.5 MB, so one upload request carries at most 4 MB of files.
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_DOC_BYTES = 4 * 1024 * 1024;

async function readUpload(file: File, maxBytes: number): Promise<Buffer> {
  if (!(file instanceof File) || file.size === 0) throw new UserError("Choose a file to upload.");
  if (file.size > maxBytes) throw new UserError(`Files must be under ${Math.round(maxBytes / 1048576)} MB.`);
  return Buffer.from(await file.arrayBuffer());
}

export type ImageShape = "square" | "cover" | "landscape" | "portrait";
const SHAPES: Record<ImageShape, { ratio: number; fit: "contain" | "cover" }> = {
  // Product and logo images sit whole on a clean white square.
  square: { ratio: 1, fit: "contain" },
  cover: { ratio: 16 / 6, fit: "cover" },
  // Category photos: shown as 4:3 tiles and 16:10 banners, so a 16:6 strip would lose most of the subject.
  landscape: { ratio: 4 / 3, fit: "cover" },
  portrait: { ratio: 4 / 5, fit: "cover" },
};

/** Validate, normalise (strip metadata, fixed shape, WebP at 3 widths) and store a public image. */
export async function storeImage(
  sql: Sql,
  file: File,
  opts: { ownerId: string; purpose: string; shape?: ImageShape },
): Promise<string> {
  const buf = await readUpload(file, MAX_IMAGE_BYTES);
  const type = sniffType(buf);
  if (!type || type === "application/pdf") throw new UserError("Images must be JPEG, PNG or WebP.");
  const meta = await sharp(buf).metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw new UserError("That image couldn't be read.");
  if (meta.width < 400 || meta.height < 400) throw new UserError("Images must be at least 400 × 400 pixels.");
  const shape = SHAPES[opts.shape ?? "square"];
  const id = randomUUID();
  const store = backend();
  for (const w of IMAGE_WIDTHS) {
    const h = Math.round(w / shape.ratio);
    const out = await sharp(buf)
      .rotate()
      .resize(w, h, { fit: shape.fit, background: "#ffffff", withoutEnlargement: false })
      .flatten({ background: "#ffffff" })
      .webp({ quality: 82 })
      .toBuffer();
    await store.put(`public/img/${id}/${w}.webp`, out, "image/webp");
  }
  await sql.query(
    `insert into files (id, owner_user_id, bucket, storage_key, purpose, mime, size_bytes, sha256, width, height)
     values ($1, $2, 'public', $3, $4, 'image/webp', $5, $6, $7, $8)`,
    [id, opts.ownerId, `public/img/${id}`, opts.purpose, buf.length, createHash("sha256").update(buf).digest("hex"), 1200, Math.round(1200 / shape.ratio)],
  );
  return id;
}

/** Validate and store an encrypted private document (PDF or image). */
export async function storePrivateDocument(
  sql: Sql,
  file: File,
  opts: { ownerId: string; purpose: string },
): Promise<string> {
  const buf = await readUpload(file, MAX_DOC_BYTES);
  const type = sniffType(buf);
  if (!type) throw new UserError("Documents must be PDF, JPEG, PNG or WebP.");
  const id = randomUUID();
  const key = `private/${id}`;
  await backend().put(key, encrypt(buf), "application/octet-stream");
  await sql.query(
    `insert into files (id, owner_user_id, bucket, storage_key, purpose, mime, size_bytes, sha256, encrypted)
     values ($1, $2, 'private', $3, $4, $5, $6, $7, true)`,
    [id, opts.ownerId, key, opts.purpose, type, buf.length, createHash("sha256").update(buf).digest("hex")],
  );
  return id;
}

export async function readPublicImage(fileId: string, width: number): Promise<Buffer | null> {
  if (!/^[0-9a-f-]{36}$/.test(fileId) || !IMAGE_WIDTHS.includes(width as never)) return null;
  return backend().get(`public/img/${fileId}/${width}.webp`);
}

/** Decrypt a private file. Callers must have checked access and logged it. */
export async function readPrivateDocument(storageKey: string): Promise<Buffer | null> {
  const blob = await backend().get(storageKey);
  return blob ? decrypt(blob) : null;
}

export async function deleteStoredFile(storageKey: string, bucket: "public" | "private"): Promise<void> {
  const keys = bucket === "public" ? IMAGE_WIDTHS.map((w) => `${storageKey}/${w}.webp`) : [storageKey];
  await backend().remove(keys);
}
