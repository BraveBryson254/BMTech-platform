import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/forms/ActionForm";
import { verifyEmailAction } from "../actions";
import { AuthShell } from "../AuthShell";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" };

type Props = { searchParams: Promise<{ t?: string }> };

/** A button rather than confirming on page load, so link scanners in mail systems can't use the token. */
async function Confirm({ searchParams }: Props) {
  const { t } = await searchParams;
  if (!t) return <p className="text-ink-muted">This link is incomplete. You can send a new one from <Link href="/account/settings" className="underline">your account settings</Link>.</p>;
  return (
    <ActionForm action={verifyEmailAction} submit="Confirm my email">
      <input type="hidden" name="token" value={t} />
    </ActionForm>
  );
}

export default function VerifyEmailPage(props: Props) {
  return (
    <AuthShell title="Confirm your email" intro="One click and your email is confirmed.">
      <Suspense><Confirm {...props} /></Suspense>
    </AuthShell>
  );
}
