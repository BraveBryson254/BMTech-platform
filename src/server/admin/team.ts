import "server-only";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify } from "@/server/notifications/notify";

/** Give an existing account an admin role. People must register first; no accounts are created here. */
export async function grantRole(emailInput: string, role: string): Promise<void> {
  const admin = await requirePermission("admins.manage");
  const email = emailInput.trim().toLowerCase();
  await asService(async (sql) => {
    if (!(await one(sql, "select 1 from roles where code = $1", [role]))) throw new UserError("Unknown role.");
    const u = await one<{ id: string; status: string }>(sql, "select id, status from users where email = $1", [email]);
    if (!u) throw new UserError("No account uses that email. Ask them to register first.", { email: "No account found." });
    if (u.status !== "active") throw new UserError("That account isn't active.");
    const r = await sql.query("insert into admin_roles (user_id, role_code, granted_by) values ($1, $2, $3) on conflict do nothing returning user_id", [u.id, role, admin.id]);
    if (!r.length) throw new UserError("They already have that role.");
    await audit(sql, { actorId: admin.id, action: "admin.grant", targetType: "user", targetId: u.id, after: { role } });
    await notify(sql, u.id, { template: "admin.granted", title: "You’ve been given admin access", body: `Role: ${role.replace(/_/g, " ")}. Sign in again if the admin menu doesn’t appear.`, link: "/admin" });
  });
}

/** Remove a role. Nobody removes their own super admin role, and the last super admin can't be removed. */
export async function revokeRole(userId: string, role: string): Promise<void> {
  const admin = await requirePermission("admins.manage");
  await asService(async (sql) => {
    if (role === "super_admin") {
      if (userId === admin.id) throw new UserError("You can’t remove your own super admin role.");
      const n = await one<{ n: number }>(sql, "select count(*)::int n from admin_roles ar join users u on u.id = ar.user_id and u.status = 'active' where ar.role_code = 'super_admin'");
      if ((n?.n ?? 0) <= 1) throw new UserError("At least one super admin must remain.");
    }
    const r = await sql.query("delete from admin_roles where user_id = $1 and role_code = $2 returning user_id", [userId, role]);
    if (!r.length) throw new UserError("They don’t have that role.");
    await audit(sql, { actorId: admin.id, action: "admin.revoke", targetType: "user", targetId: userId, before: { role } });
  });
}
