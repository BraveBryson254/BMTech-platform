import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input } from "@/components/forms/ActionForm";
import { requireViewer } from "@/server/auth/guards";
import { PASSWORD_MIN } from "@/server/auth/password";
import { asService, one } from "@/server/db";
import { preferencesFor } from "@/server/notifications/preferences";
import { changePasswordAction, notificationPrefsAction, resendVerificationAction, updateProfileAction } from "../actions";

export const metadata: Metadata = { title: "Account settings", robots: { index: false } };

async function Forms() {
  const viewer = await requireViewer("/account/settings");
  const me = await asService((sql) => one<{ phone: string | null; email_verified_at: Date | null }>(sql, "select phone, email_verified_at from users where id = $1", [viewer.id]));
  const prefs = await preferencesFor(viewer.id);
  const live = (["email", "sms", "whatsapp"] as const).filter((c) => prefs.channels[c]);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="mb-4 font-semibold">Profile</h2>
        <ActionForm action={updateProfileAction} submit="Save profile">
          <Input label="Full name" name="fullName" defaultValue={viewer.fullName} required />
          <Input label="Phone" name="phone" type="tel" defaultValue={me?.phone ?? ""} optional />
        </ActionForm>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Email</h2>
        <p className="mb-4 text-ink-muted">{viewer.email} · {me?.email_verified_at ? "Confirmed" : "Not confirmed yet"}</p>
        {!me?.email_verified_at && <ActionForm action={resendVerificationAction} submit="Send a new confirmation link" />}
      </Card>
      <Card className="lg:col-span-2">
        <h2 className="mb-1 font-semibold">Notifications</h2>
        <p className="mb-4 text-ink-muted">You always get updates here in your account. Choose what else reaches you{live.length < 3 ? "; channels BMTech hasn't switched on yet are hidden" : ""}.</p>
        <ActionForm action={notificationPrefsAction} submit="Save notification choices">
          {(prefs.channels.sms || prefs.channels.whatsapp) && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 font-semibold">Messages to {prefs.phone ?? "your phone"}</legend>
              {!prefs.phone && <p className="text-[0.92rem] text-ink-muted">Add a phone number to your profile to get texts or WhatsApp messages.</p>}
              {prefs.channels.sms && <Checkbox name="consent:sms" label="I agree to receive SMS from BMTech" defaultChecked={prefs.consent.sms} disabled={!prefs.phone} />}
              {prefs.channels.whatsapp && <Checkbox name="consent:whatsapp" label="I agree to receive WhatsApp messages from BMTech" defaultChecked={prefs.consent.whatsapp} disabled={!prefs.phone} />}
            </fieldset>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[0.95rem]">
              <thead><tr className="text-ink-muted"><th className="py-2 pr-4 font-normal">Topic</th>{live.map((c) => <th key={c} className="px-3 py-2 font-normal">{{ email: "Email", sms: "SMS", whatsapp: "WhatsApp" }[c]}</th>)}</tr></thead>
              <tbody className="divide-y divide-[var(--rule)]">
                {prefs.rows.map((r) => (
                  <tr key={r.category}>
                    <th scope="row" className="py-2.5 pr-4 font-normal"><span className="font-semibold">{r.label}</span><span className="block text-[0.85rem] text-ink-muted">{r.hint}{r.required ? " Email can't be switched off." : ""}</span></th>
                    {live.map((c) => (
                      <td key={c} className="px-3 py-2.5">
                        <input type="checkbox" name={`${r.category}:${c}`} defaultChecked={r[c]} disabled={c === "email" && r.required}
                          aria-label={`${r.label} by ${c}`} className="size-5 accent-[var(--accent)]" />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ActionForm>
      </Card>
      <Card>
        <h2 className="mb-4 font-semibold">Password</h2>
        <ActionForm action={changePasswordAction} submit="Change password">
          <Input label="Current password" name="current" type="password" autoComplete="current-password" />
          <Input label="New password" name="next" type="password" autoComplete="new-password" hint={`At least ${PASSWORD_MIN} characters.`} />
        </ActionForm>
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageTitle>Settings</PageTitle>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Forms /></Suspense>
    </>
  );
}
