import postgres from "postgres";
import type { Driver } from "./types";

/** Hosted Postgres (Supabase). Use the session pooler URL; transactions need a stable connection. */
export function postgresDriver(url: string): Driver {
  const client = postgres(url, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    prepare: false,
    types: { bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: (v: string) => Number(v) } },
  });
  return {
    transaction: async (fn) =>
      (await client.begin((tx) =>
        fn({ query: async (text, params) => (await tx.unsafe(text, (params ?? []) as never[])) as never }),
      )) as never,
    exec: async (script) => {
      await client.begin((tx) => tx.unsafe(script));
    },
    close: () => client.end(),
  };
}
