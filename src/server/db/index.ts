import "server-only";
import { migrate } from "./migrate";
import type { Driver, Sql } from "./types";

export type { Sql } from "./types";

/**
 * One database for the whole app.
 * - DATABASE_URL set → Postgres (Supabase in staging and production) via postgres.js.
 * - Otherwise → embedded PGlite in ./.data (development and tests), migrated and seeded on boot.
 */
const g = globalThis as unknown as { __bmDriver?: Promise<Driver> };

async function createDriver(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { postgresDriver } = await import("./postgres");
    return postgresDriver(url);
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_EMBEDDED_DB !== "1") {
    throw new Error("DATABASE_URL is required in production.");
  }
  const { pgliteDriver } = await import("./pglite");
  const driver = await pgliteDriver(process.env.PGLITE_DIR ?? ".data/pglite");
  await migrate(driver, { seed: true });
  return driver;
}

export function driver(): Promise<Driver> {
  g.__bmDriver ??= createDriver().catch((err) => {
    g.__bmDriver = undefined;
    throw err;
  });
  return g.__bmDriver;
}

/** Server-trusted work (jobs, webhooks, admin actions after a permission check). Bypasses RLS. */
export async function asService<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
  return (await driver()).transaction(fn);
}

/** Work done on behalf of a person: row-level security applies. `null` = signed-out visitor. */
export async function asUser<T>(userId: string | null, fn: (sql: Sql) => Promise<T>): Promise<T> {
  return (await driver()).transaction(async (sql) => {
    await sql.query(userId ? "set local role bm_user" : "set local role bm_anon");
    await sql.query("select set_config('app.user_id', $1, true)", [userId ?? ""]);
    return fn(sql);
  });
}

/** Fetch exactly one row or null. */
export async function one<T>(sql: Sql, text: string, params?: unknown[]): Promise<T | null> {
  const rows = await sql.query<T>(text, params);
  return rows[0] ?? null;
}
