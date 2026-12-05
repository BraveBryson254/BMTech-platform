import "server-only";
import { asService } from "@/server/db";
import { UserError } from "@/server/errors";

/**
 * Fixed-window limiter kept in Postgres so it holds across server instances.
 * Throws a UserError when the key has used its allowance for the window.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const hits = await asService(async (sql) => {
    const rows = await sql.query<{ hits: number }>(
      `insert into rate_limits (key, window_start, hits) values ($1, now(), 1)
       on conflict (key) do update set
         hits = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.hits + 1 end,
         window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
       returning hits`,
      [key, windowSeconds],
    );
    return rows[0].hits;
  });
  if (hits > limit) throw new UserError("Too many attempts. Please wait a few minutes and try again.");
}
