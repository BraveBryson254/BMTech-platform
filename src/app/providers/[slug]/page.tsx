import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/components/app/Panel";
import { Container } from "@/components/design-system";
import { ServiceCard } from "@/components/provider/ServiceCard";
import { fmtDate } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { providerProfile } from "@/server/providers/queries";
import { providerReviews } from "@/server/reviews";
import { ActionForm, Select, TextArea } from "@/components/forms/ActionForm";
import { reportReviewAction } from "../../provider/actions";

export const metadata: Metadata = { title: "Provider" };
type Props = { params: Promise<{ slug: string }> };

async function Profile({ params }: Props) {
  const { slug } = await params;
  const viewer = await getViewer();
  const d = await providerProfile(viewer?.id ?? null, slug);
  if (!d) notFound();
  const { provider: p, licence, qualifications, services, profession } = d;
  const rv = await providerReviews(p.id);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <p className="text-ink-muted">{profession}</p>
        <h1 className="mt-1 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">{p.display_name}</h1>
        <p className="mt-1 text-ink-muted">{[p.professional_title, p.area, p.city].filter(Boolean).join(", ")}</p>
        <div className="mt-6 whitespace-pre-line leading-relaxed">{p.bio}</div>
        <h2 className="mb-3 mt-10 font-semibold">Services</h2>
        {services.length ? <div className="grid gap-4 sm:grid-cols-2">{services.map((s) => <ServiceCard key={s.id} s={s} />)}</div> : <p className="text-ink-muted">No bookable services right now.</p>}
        {rv.shown && (
          <section aria-labelledby="reviews-title">
            <h2 id="reviews-title" className="mb-1 mt-10 font-semibold">Reviews</h2>
            <p className="mb-4 text-[0.9rem] text-ink-muted">
              {rv.count ? `${rv.avg?.toFixed(1)} out of 5 from ${rv.count} completed booking${rv.count > 1 ? "s" : ""}.` : "No reviews yet."} Only customers with a completed booking can review.
            </p>
            <ul className="grid gap-4">
              {rv.reviews.map((r) => (
                <li key={r.id} className="border-b border-rule pb-4">
                  <p aria-label={`${r.rating} out of 5 stars`}>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)} <span className="text-[0.85rem] text-ink-muted">{r.service} · {fmtDate(r.created_at)}</span></p>
                  {r.body && <p className="mt-1 whitespace-pre-line text-[0.93rem]">{r.body}</p>}
                  {viewer && (
                    <details className="mt-2 text-[0.85rem]">
                      <summary className="cursor-pointer text-ink-muted">Report</summary>
                      <ActionForm action={reportReviewAction} submit="Send report" submitVariant="secondary" className="mt-2 max-w-md">
                        <input type="hidden" name="reviewId" value={r.id} />
                        <Select label="Why" name="reason" options={[{ value: "abusive", label: "Abusive or hateful" }, { value: "false", label: "Not about a real booking or false" }, { value: "private_information", label: "Shares private or health information" }, { value: "spam", label: "Spam or advertising" }, { value: "other", label: "Something else" }]} />
                        <TextArea label="Details" name="detail" rows={2} optional />
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <aside className="grid h-fit gap-4">
        <Card>
          <h2 className="font-semibold">Verification</h2>
          {licence ? (
            <dl className="mt-3 grid gap-1 text-[0.92rem]">
              <dt className="text-ink-muted">Licensed by</dt><dd>{licence.regulator_name}</dd>
              <dt className="mt-2 text-ink-muted">Registration number</dt><dd>{licence.registration_number}</dd>
              <dt className="mt-2 text-ink-muted">Valid until</dt><dd>{fmtDate(licence.expires_on)}</dd>
              <dt className="mt-2 text-ink-muted">Checked by BMTech</dt><dd>{fmtDate(licence.verified_at)}</dd>
            </dl>
          ) : <p className="mt-2 text-[0.92rem] text-ink-muted">Identity checked by BMTech. This profession doesn’t need a licence under BMTech’s current rules.</p>}
          <p className="mt-4 text-[0.8rem] text-ink-muted">BMTech checks licences against the regulator’s records when they’re uploaded and renewed. You can confirm with the regulator directly.</p>
        </Card>
        {qualifications.length > 0 && (
          <Card><h2 className="font-semibold">Qualifications</h2>
            <ul className="mt-3 grid gap-2 text-[0.92rem]">{qualifications.map((q, i) => <li key={i}>{q.title}<span className="block text-ink-muted">{q.institution}{q.year_awarded ? `, ${q.year_awarded}` : ""}</span></li>)}</ul>
          </Card>
        )}
      </aside>
    </div>
  );
}

export default function ProviderPage(props: Props) {
  return <Container className="pb-24 pt-10"><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Profile {...props} /></Suspense></Container>;
}
