import postgres from "postgres";
import type { Driver } from "./types";

/** Hosted Postgres (Supabase). On Vercel use the transaction pooler (port 6543): all session state is transaction-local. */
export function postgresDriver(url: string): Driver {
  const client = postgres(url, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    prepare: false,
    types: {
      bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: (v: string) => Number(v) },
      // Callers pass JSON.stringify'd text to json/jsonb params. The default serializer would encode it
      // again, storing every value as a JSON string ('false' -> '"false"'). Text passes through as-is.
      json: {
        to: 3802,
        from: [114, 3802],
        serialize: (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v)),
        parse: (v: string) => JSON.parse(v),
      },
    },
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
