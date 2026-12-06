import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, Checkbox, Input } from "@/components/forms/ActionForm";
import { PASSWORD_MIN } from "@/server/auth/password";
import { registerAction } from "../actions";
import { AuthShell } from "../AuthShell";
import { AuthNotice, GoogleButton } from "../GoogleButton";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

async function RegisterForm({ searchParams }: Props) {
  const { next, error } = await searchParams;
  return (
    <>
    <AuthNotice message={error} />
    <GoogleButton next={next} />
    <ActionForm action={registerAction} submit="Create account" secondary={<Link href="/login" className="text-[0.95rem] font-semibold text-ink-muted hover:text-ink">I already have an account</Link>}>
      <input type="hidden" name="next" value={next ?? ""} />
      <Input label="Full name" name="fullName" autoComplete="name" required />
      <Input label="Email" name="email" type="email" autoComplete="email" required />
      <Input label="Phone" name="phone" type="tel" autoComplete="tel" optional hint="Used for delivery and booking updates." />
      <Input label="Password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required hint={`At least ${PASSWORD_MIN} characters.`} />
      <Checkbox name="terms" label="I agree to BMTech's terms of use and privacy policy." />
    </ActionForm>
    </>
  );
}

export default function RegisterPage(props: Props) {
  return (
    <AuthShell title="Create your account" intro="One account for shopping, quotations and bookings. You can apply to sell or offer services later.">
      <Suspense><RegisterForm {...props} /></Suspense>
    </AuthShell>
  );
}
