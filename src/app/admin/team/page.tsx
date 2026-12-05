import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle, Table } from "@/components/app/Panel";
import { ActionForm, Input, Select } from "@/components/forms/ActionForm";
import { fmtDate } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { grantRoleAction, revokeRoleAction } from "../actions";

export const metadata: Metadata = { title: "Admin team · Admin", robots: { index: false } };

async function Team() {
  const viewer = await requireAdminPage("/admin/team", "admins.manage");
  const { members, roles } = await asService(async (sql) => ({
    members: await sql.query<{ user_id: string; full_name: string; email: string; role_code: string; role: string; granted_at: Date; granted_by: string | null }>(
      `select ar.user_id, u.full_name, u.email::text email, ar.role_code, r.name role, ar.granted_at, g.email::text granted_by
         from admin_roles ar join users u on u.id = ar.user_id join roles r on r.code = ar.role_code left join users g on g.id = ar.granted_by
        order by u.full_name, r.name`),
    roles: await sql.query<{ code: string; name: string; description: string; perms: string[] }>(
      "select r.code, r.name, r.description, array_agg(rp.permission_code order by rp.permission_code) perms from roles r join role_permissions rp on rp.role_code = r.code group by r.code order by r.name"),
  }));
  return (
    <div className="grid gap-10">
      <Table head={["Person", "Role", "Since", ""]} empty="No admins."
        rows={members.map((m) => [
          <span key="p">{m.full_name}<span className="block text-[0.85rem] text-ink-muted">{m.email}</span></span>, m.role,
          <span key="d" className="text-[0.85rem]">{fmtDate(m.granted_at)}{m.granted_by && <span className="block text-ink-muted">by {m.granted_by}</span>}</span>,
          m.user_id === viewer.id && m.role_code === "super_admin" ? <span key="x" className="text-[0.85rem] text-ink-muted">You</span> : (
            <ActionForm key="x" action={revokeRoleAction} submit="Remove role" submitVariant="secondary">
              <input type="hidden" name="userId" value={m.user_id} /><input type="hidden" name="role" value={m.role_code} />
            </ActionForm>
          ),
        ])} />
      <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <h2 className="mb-3 font-semibold">Give someone a role</h2>
          <ActionForm action={grantRoleAction} submit="Grant role">
            <Input label="Their account email" name="email" type="email" hint="They must already have a BMTech account." required />
            <Select label="Role" name="role" options={roles.map((r) => ({ value: r.code, label: r.name }))} />
          </ActionForm>
        </div>
        <div>
          <h2 className="mb-3 font-semibold">What each role can do</h2>
          <dl className="grid gap-3 text-[0.9rem]">
            {roles.map((r) => <div key={r.code}><dt className="font-medium">{r.name}</dt><dd className="text-ink-muted">{r.description}. {r.perms.join(", ")}</dd></div>)}
          </dl>
        </div>
      </section>
    </div>
  );
}

export default function TeamPage() {
  return <><PageTitle sub="Every grant and removal is recorded in the audit log.">Admin team</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Team /></Suspense></>;
}
