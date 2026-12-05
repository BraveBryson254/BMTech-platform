import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Driver } from "./types";

const ROOT = process.env.BM_DB_DIR ?? join(process.cwd(), "db");

function sqlFiles(dir: string): { name: string; sql: string }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}

/** Apply pending migrations in order, each in its own transaction; then (optionally) seed reference data. */
export async function migrate(driver: Driver, { seed = false } = {}): Promise<string[]> {
  await driver.exec(`create table if not exists public._migrations (
    name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set(
    (await driver.transaction((sql) => sql.query<{ name: string }>("select name from public._migrations"))).map((r) => r.name),
  );
  const applied: string[] = [];
  for (const file of sqlFiles(join(ROOT, "migrations"))) {
    if (done.has(file.name)) continue;
    await driver.exec(`${file.sql}\ninsert into public._migrations (name) values ('${file.name}');`);
    applied.push(file.name);
  }
  if (seed) {
    for (const file of sqlFiles(join(ROOT, "seed"))) await driver.exec(file.sql);
  }
  return applied;
}
