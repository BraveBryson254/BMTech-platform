/**
 * Database CLI. Uses DATABASE_URL when set, otherwise the embedded dev database.
 *   npm run db:migrate            apply pending migrations
 *   npm run db:seed               apply migrations, then idempotent reference data
 *   npm run db:create-admin -- --email you@example.com --name "Full Name" [--role super_admin]
 *     The password is read from the BM_ADMIN_PASSWORD environment variable; nothing is defaulted.
 */
import { migrate } from "../src/server/db/migrate.ts";
import { hashPassword, PASSWORD_MIN } from "../src/server/auth/password.ts";
import type { Driver } from "../src/server/db/types.ts";

async function connect(): Promise<Driver> {
  if (process.env.DATABASE_URL) {
    const { postgresDriver } = await import("../src/server/db/postgres.ts");
    return postgresDriver(process.env.DATABASE_URL);
  }
  const { pgliteDriver } = await import("../src/server/db/pglite.ts");
  return pgliteDriver(process.env.PGLITE_DIR ?? ".data/pglite");
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const command = process.argv[2];
const db = await connect();
try {
  if (command === "migrate" || command === "seed") {
    const applied = await migrate(db, { seed: command === "seed" });
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Schema up to date.");
    if (command === "seed") console.log("Reference data seeded.");
  } else if (command === "create-admin") {
    const email = flag("email");
    const name = flag("name");
    const role = flag("role") ?? "super_admin";
    const password = process.env.BM_ADMIN_PASSWORD;
    if (!email || !name) throw new Error('Usage: db:create-admin -- --email <email> --name "<full name>" [--role <role>]');
    if (!password || password.length < PASSWORD_MIN) throw new Error(`Set BM_ADMIN_PASSWORD (at least ${PASSWORD_MIN} characters).`);
    await migrate(db, { seed: true });
    const hash = await hashPassword(password);
    await db.transaction(async (sql) => {
      const [user] = await sql.query<{ id: string }>(
        `insert into users (email, full_name, password_hash) values ($1, $2, $3)
         on conflict (email) do update set password_hash = excluded.password_hash returning id`,
        [email, name, hash],
      );
      await sql.query("insert into customer_profiles (user_id) values ($1) on conflict do nothing", [user.id]);
      await sql.query("insert into admin_roles (user_id, role_code) values ($1, $2) on conflict do nothing", [user.id, role]);
      await sql.query(
        "insert into audit.events (actor_id, actor_kind, action, target_type, target_id, after) values ($1, 'system', 'admin.granted_by_cli', 'user', $2, $3)",
        [user.id, user.id, JSON.stringify({ role })],
      );
    });
    console.log(`Admin ${email} has role ${role}.`);
  } else {
    throw new Error("Commands: migrate | seed | create-admin");
  }
} finally {
  await db.close();
}
