import type { Metadata } from "next";
import { AwaitingConfiguration, Breadcrumbs, ButtonLink, Container } from "@/components/design-system";
import { CONTACT, SOCIAL, whatsappUrl } from "@/content/company";

export const metadata: Metadata = {
  title: "Contact",
  description: `Call BMTech on ${CONTACT.phoneDisplay}, email ${CONTACT.email} or message on WhatsApp.`,
};

const channels = [
  { label: "Call", value: CONTACT.phoneDisplay, href: `tel:${CONTACT.phoneE164}` },
  { label: "Email", value: CONTACT.email, href: `mailto:${CONTACT.email}` },
  { label: "WhatsApp", value: CONTACT.whatsappDisplay, href: whatsappUrl(), external: true },
] as const;

export default function ContactPage() {
  return (
    <Container className="pb-24 pt-10 lg:pt-14">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Contact" }]} />
      <h1 className="mt-10 font-display text-[length:var(--text-step-4)] font-semibold leading-[1.02] tracking-[-0.03em]">
        Contact BMTech
      </h1>
      <p className="mt-6 max-w-[36rem] text-[length:var(--text-step-1)] text-ink-muted">
        Questions about a service, a quotation or working together: call, email or message on WhatsApp.
      </p>

      <ul className="mt-12 grid max-w-[52rem] gap-px overflow-hidden rounded-[var(--radius-m)] border border-rule bg-[var(--rule)]">
        {channels.map((c) => (
          <li key={c.label} className="bg-surface">
            <a
              href={c.href}
              {...("external" in c && { target: "_blank", rel: "noopener noreferrer" })}
              className="group block p-8 transition-colors hover:bg-surface-raised">
              <span className="block text-ink-muted">{c.label}</span>
              <span className="mt-2 block [overflow-wrap:anywhere] font-display text-[length:var(--text-step-2)] font-semibold group-hover:text-accent">
                {c.value}
              </span>
            </a>
          </li>
        ))}
      </ul>

      <div className="mt-12 flex flex-wrap gap-3">
        <ButtonLink href="/services" magnetic>Book a service</ButtonLink>
        <ButtonLink href="/quotes/new" variant="secondary">Get a quote</ButtonLink>
      </div>

      <section aria-labelledby="social-title" className="mt-16">
        <h2 id="social-title" className="font-display text-[length:var(--text-step-2)] font-semibold">Follow BMTech</h2>
        <ul className="mt-5 flex flex-wrap gap-3">
          {SOCIAL.map((s) => (
            <li key={s.name}>
              <a
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-full border border-rule px-5 font-semibold hover:border-accent hover:text-accent"
              >
                {s.name}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-16 max-w-[52rem]">
        <AwaitingConfiguration title="Office address and legal pages are not published yet">
          They will appear here once confirmed.
        </AwaitingConfiguration>
      </div>
    </Container>
  );
}
