import { mkdirSync } from "node:fs";
import { PGlite, types } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import type { Driver } from "./types";

/** Embedded Postgres for development and tests. `memory://` keeps nothing on disk. */
export async function pgliteDriver(dir: string): Promise<Driver> {
  if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir.startsWith("memory://") ? undefined : dir, {
    extensions: { btree_gist, citext, pg_trgm, pgcrypto },
    // Money is bigint minor units; Number is exact up to 9e15.
    parsers: { [types.INT8]: (v: string) => Number(v) },
  });
  return {
    transaction: (fn) =>
      db.transaction((tx) => fn({ query: async (text, params) => (await tx.query(text, params)).rows as never })),
    exec: async (script) => {
      await db.transaction(async (tx) => {
        await tx.exec(script);
      });
    },
    close: () => db.close(),
  };
}
