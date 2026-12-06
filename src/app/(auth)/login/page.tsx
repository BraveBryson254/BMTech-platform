import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { loginAction } from "../actions";
import { AuthShell } from "../AuthShell";
import { AuthNotice, GoogleButton } from "../GoogleButton";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

async function LoginForm({ searchParams }: Props) {
  const { next, error } = await searchParams;
  return (
    <>
    <AuthNotice message={error} />
    <GoogleButton next={next} />
    <ActionForm action={loginAction} submit="Sign in" secondary={<Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-[0.95rem] font-semibold text-ink-muted hover:text-ink">Create an account</Link>}>
      <input type="hidden" name="next" value={next ?? ""} />
      <Input label="Email" name="email" type="email" autoComplete="email" required />
      <Input label="Password" name="password" type="password" autoComplete="current-password" required />
      <Link href="/forgot-password" className="justify-self-start text-[0.92rem] font-semibold text-ink-muted underline-offset-4 hover:text-ink hover:underline">Forgot your password?</Link>
    </ActionForm>
    </>
  );
}

export default function LoginPage(props: Props) {
  return (
    <AuthShell title="Sign in" intro="Use your BMTech account to check out, book services and manage quotations.">
      <Suspense><LoginForm {...props} /></Suspense>
    </AuthShell>
  );
}
