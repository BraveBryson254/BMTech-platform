import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/components/app/Panel";
import { Container } from "@/components/design-system";
import { ActionForm, Select, TextArea } from "@/components/forms/ActionForm";
import { SlotPicker } from "@/components/provider/SlotPicker";
import { money } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { slotsForService } from "@/server/providers/bookings";
import { serviceBySlug } from "@/server/providers/queries";
import { MODE_LABELS } from "@/server/providers/services";
import { bookAction } from "../../provider/actions";

export const metadata: Metadata = { title: "Service" };
type Props = { params: Promise<{ slug: string }> };

async function Service({ params }: Props) {
  const { slug } = await params;
  const viewer = await getViewer();
  const s = await serviceBySlug(viewer?.id ?? null, slug);
  if (!s) notFound();
  const bookable = s.price_mode !== "quote" && s.price_minor != null;
  const slots = bookable ? (await slotsForService(viewer?.id ?? null, s.id)).map((d) => d.toISOString()) : [];
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div>
        <p className="text-ink-muted">{s.category}</p>
        <h1 className="mt-1 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">{s.name}</h1>
        <p className="mt-2">By <Link href={`/providers/${s.provider_slug}`} className="underline">{s.provider_name}</Link>{s.city && ` · ${s.city}`}</p>
        {s.regulated && <p className="mt-2 text-[0.9rem] text-[#7ee2b3]">Regulated service. BMTech has verified this provider’s current licence; see the profile for details.</p>}
        <div className="mt-6 whitespace-pre-line leading-relaxed">{s.description}</div>
        {s.booking_requirements && <Card className="mt-6"><h2 className="font-semibold">Before you book</h2><p className="mt-2 whitespace-pre-line text-ink-muted">{s.booking_requirements}</p></Card>}
        <Card className="mt-4"><h2 className="font-semibold">Cancellation</h2><p className="mt-2 whitespace-pre-line text-ink-muted">{s.cancellation_policy}</p></Card>
      </div>
      <aside className="h-fit rounded-[var(--radius-m)] border border-rule bg-surface-raised p-5 lg:sticky lg:top-32">
        <p className="text-[1.4rem] font-semibold">{bookable ? money(s.price_minor, s.currency) : "Price on request"}</p>
        <p className="text-[0.9rem] text-ink-muted">{s.duration_minutes} minutes</p>
        {!bookable ? (
          <p className="mt-4 text-[0.93rem]">Contact the provider through their profile to discuss your needs.</p>
        ) : !viewer ? (
          <Link href={`/login?next=/services/${s.slug}`} className="mt-5 flex min-h-12 items-center justify-center rounded-full bg-accent font-semibold text-accent-ink">Sign in to book</Link>
        ) : (
          <ActionForm action={bookAction} submit={`Book and pay ${money(s.price_minor, s.currency)}`} className="mt-5">
            <input type="hidden" name="serviceId" value={s.id} /><input type="hidden" name="back" value={`/services/${s.slug}`} />
            <SlotPicker slots={slots} />
            <Select label="Where" name="deliveryMode" options={s.delivery_modes.map((m) => ({ value: m, label: MODE_LABELS[m as keyof typeof MODE_LABELS] ?? m }))} />
            <TextArea label="Anything the provider should know?" name="notes" rows={3} optional hint="Don’t include ID numbers. Clinical details are best shared at the appointment." />
            <p className="text-[0.82rem] text-ink-muted">Your time is held for a few minutes while you pay. The booking is confirmed after payment and the provider’s confirmation.</p>
          </ActionForm>
        )}
      </aside>
    </div>
  );
}

export default function ServicePage(props: Props) {
  return <Container className="pb-24 pt-10"><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Service {...props} /></Suspense></Container>;
}
