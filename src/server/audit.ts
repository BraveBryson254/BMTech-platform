import "server-only";
import type { Sql } from "@/server/db";

export interface AuditEntry {
  actorId: string | null;
  actorKind?: "admin" | "user" | "system";
  action: string;
  targetType: string;
  targetId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

/** Write inside the same transaction as the change, so a change never lands without its record. */
export async function audit(sql: Sql, e: AuditEntry): Promise<void> {
  await sql.query(
    `insert into audit.events (actor_id, actor_kind, action, target_type, target_id, before, after, reason, ip, user_agent)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      e.actorId,
      e.actorKind ?? "admin",
      e.action,
      e.targetType,
      e.targetId ?? null,
      e.before === undefined ? null : JSON.stringify(e.before),
      e.after === undefined ? null : JSON.stringify(e.after),
      e.reason ?? null,
      e.ip ?? null,
      e.userAgent ?? null,
    ],
  );
}
