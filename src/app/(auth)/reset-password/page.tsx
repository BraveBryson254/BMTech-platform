import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { PASSWORD_MIN } from "@/server/auth/password";
import { resetPasswordAction } from "../actions";
import { AuthShell } from "../AuthShell";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false }, referrer: "no-referrer" };

type Props = { searchParams: Promise<{ t?: string }> };

async function ResetForm({ searchParams }: Props) {
  const { t } = await searchParams;
  if (!t) return <p className="text-ink-muted">This link is incomplete. <Link href="/forgot-password" className="underline">Ask for a new one</Link>.</p>;
  return (
    <ActionForm action={resetPasswordAction} submit="Save new password">
      <input type="hidden" name="token" value={t} />
      <Input label="New password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required hint={`At least ${PASSWORD_MIN} characters. You'll be signed out on other devices.`} />
    </ActionForm>
  );
}

export default function ResetPasswordPage(props: Props) {
  return (
    <AuthShell title="Choose a new password" intro="Reset links work once, for 30 minutes.">
      <Suspense><ResetForm {...props} /></Suspense>
    </AuthShell>
  );
}
