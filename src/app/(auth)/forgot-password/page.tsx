import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { forgotPasswordAction } from "../actions";
import { AuthShell } from "../AuthShell";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Reset your password" intro="Enter the email you sign in with. We'll send a link to choose a new password.">
      <ActionForm action={forgotPasswordAction} submit="Send reset link" secondary={<Link href="/login" className="text-[0.95rem] font-semibold text-ink-muted hover:text-ink">Back to sign in</Link>}>
        <Input label="Email" name="email" type="email" autoComplete="email" required />
      </ActionForm>
    </AuthShell>
  );
}
