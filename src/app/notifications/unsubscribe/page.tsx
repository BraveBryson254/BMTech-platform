import type { Metadata } from "next";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { ActionForm } from "@/components/forms/ActionForm";
import { readUnsubscribeToken } from "@/server/notifications/unsubscribe";
import { CATEGORIES } from "@/server/notifications/templates";
import { unsubscribeAction } from "./actions";

export const metadata: Metadata = { title: "Email preferences", robots: { index: false }, referrer: "no-referrer" };

type Props = { searchParams: Promise<{ t?: string }> };

async function Body({ searchParams }: Props) {
  const { t } = await searchParams;
  const parsed = t ? readUnsubscribeToken(t) : null;
  if (!t || !parsed) return <p className="text-ink-muted">This link isn’t valid. You can change what you receive in your account settings.</p>;
  const c = CATEGORIES[parsed.category];
  if (c.required) return <p className="text-ink-muted">{c.label} emails can’t be switched off because they protect your account or money owed to you.</p>;
  return (
    <ActionForm action={unsubscribeAction} submit={`Stop ${c.label.toLowerCase()} emails`}>
      <input type="hidden" name="t" value={t} />
      <p className="text-ink-muted">You’ll still see these updates in your BMTech account.</p>
    </ActionForm>
  );
}

export default function UnsubscribePage(props: Props) {
  return (
    <Container className="grid max-w-[520px] gap-4 pb-24 pt-12">
      <h1 className="font-display text-[length:var(--text-step-3)] font-semibold">Email preferences</h1>
      <Suspense><Body {...props} /></Suspense>
    </Container>
  );
}
