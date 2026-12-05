import type { Metadata } from "next";
import {
  AwaitingConfiguration,
  Badge,
  Breadcrumbs,
  Button,
  Container,
  Field,
  Price,
} from "@/components/design-system";
import { DIVISIONS } from "@/lib/divisions";
import type { PriceSpec } from "@/lib/money";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

const COLOURS = [
  ["Obsidian", "--bm-obsidian", "Page background"],
  ["Graphite", "--bm-graphite", "Surfaces"],
  ["Midnight", "--bm-midnight", "Deep sections, Electrical"],
  ["Electric violet", "--bm-violet", "Brand colour; buttons use #7354ff for AA"],
  ["Cobalt", "--bm-cobalt", "Links, Healthcare"],
  ["Iridescent cyan", "--bm-cyan", "Chromatic edge, focus"],
  ["Silver", "--bm-silver", "Secondary text, rules"],
  ["Champagne", "--bm-champagne", "Premium details, Forex"],
] as const;

/** Illustration values only. Real prices come from the database from Phase 3. */
const EXAMPLES: { label: string; spec: PriceSpec }[] = [
  { label: "Fixed", spec: { model: "fixed", currency: "KES", amountMinor: 250000n, provisional: false, taxInclusive: true } },
  { label: "Starting from", spec: { model: "from", currency: "KES", amountMinor: 120000n, provisional: true } },
  { label: "Range", spec: { model: "range", currency: "KES", amountMinor: 300000n, maxMinor: 450000n, provisional: true, taxInclusive: false } },
  { label: "Custom quotation", spec: { model: "quote", currency: "KES", provisional: false } },
  { label: "Consultation first", spec: { model: "consultation_first", currency: "KES", provisional: false } },
  { label: "Deposit plus balance", spec: { model: "deposit_balance", currency: "KES", amountMinor: 8000000n, depositMinor: 2400000n, provisional: true } },
];

const TYPE_STEPS = [
  ["step-5", "Hero display", "font-display font-semibold tracking-[-0.035em] leading-none"],
  ["step-4", "Page title", "font-display font-semibold tracking-[-0.03em] leading-tight"],
  ["step-3", "Section heading", "font-display font-semibold tracking-[-0.02em] leading-tight"],
  ["step-2", "Sub-heading", "font-semibold"],
  ["step-1", "Lead paragraph", "font-medium"],
  ["step-0", "Body text in Manrope, set for comfortable reading on phones.", ""],
  ["step--1", "Small print and captions", "text-ink-muted"],
] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-rule py-14">
      <h2 className="mb-8 text-[length:var(--text-step-2)] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignSystemPage() {
  return (
    <Container className="pb-16 pt-10">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Design system" }]} />
      <h1 className="mt-8 font-display text-[length:var(--text-step-4)] font-semibold tracking-[-0.03em]">
        Chromatic Flow
      </h1>
      <p className="mt-4 max-w-[40rem] text-ink-muted">
        The BMTech design system, Phase 1 review build. Tokens, type, components and division environments.
      </p>

      <Section title="Colour">
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {COLOURS.map(([name, token, use]) => (
            <li key={token} className="overflow-hidden rounded-[var(--radius-m)] border border-rule">
              <div className="h-20" style={{ background: `var(${token})` }} />
              <div className="p-3 text-[length:var(--text-step--1)]">
                <p className="font-semibold">{name}</p>
                <p className="text-ink-muted">{use}</p>
                <code className="text-ink-muted">{token}</code>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Type">
        <div className="grid gap-6">
          {TYPE_STEPS.map(([step, sample, cls]) => (
            <div key={step} className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:items-baseline">
              <code className="text-[length:var(--text-step--1)] text-ink-muted">{step}</code>
              <p className={cls} style={{ fontSize: `var(--text-${step})` }}>
                {sample}
              </p>
            </div>
          ))}
          <div className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:items-baseline">
            <code className="text-[length:var(--text-step--1)] text-ink-muted">serif</code>
            <p className="max-w-[38rem] font-serif text-[1.15rem] leading-[1.75]">
              Newsreader carries long Knowledge Hub articles, where a reading face makes extended text easier to follow.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button magnetic>Book a service</Button>
          <Button variant="secondary">Get a quote</Button>
          <Button variant="quiet">Read the article</Button>
          <Button disabled>Unavailable</Button>
        </div>
      </Section>

      <Section title="Prices">
        <p className="mb-6 max-w-[40rem] text-[length:var(--text-step--1)] text-ink-muted">
          Example values to show each pricing model. They are not BMTech prices.
        </p>
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {EXAMPLES.map(({ label, spec }) => (
            <li key={label} className="grid gap-2 border-l border-rule pl-4">
              <span className="text-[length:var(--text-step--1)] text-ink-muted">{label}</span>
              <Price spec={spec} />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Badges and states">
        <div className="flex flex-wrap gap-2">
          <Badge>Home service</Badge>
          <Badge tone="accent">Online</Badge>
          <Badge tone="provisional">Provisional price</Badge>
          <Badge tone="awaiting">Awaiting configuration</Badge>
        </div>
        <div className="mt-6 max-w-xl">
          <AwaitingConfiguration title="YouTube channel awaiting configuration">
            Videos appear once an administrator adds real URLs.
          </AwaitingConfiguration>
        </div>
      </Section>

      <Section title="Form field">
        <div className="grid max-w-md gap-6">
          <Field label="Phone number" hint="Used for M-Pesa and booking updates." placeholder="07XX XXX XXX" inputMode="tel" />
          <Field label="Email" type="email" defaultValue="name@" error="Enter an email address like name@example.com." />
        </div>
      </Section>

      <Section title="Division environments">
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {DIVISIONS.map((d) => (
            <li
              key={d.slug}
              data-division={d.slug}
              className="grid gap-3 rounded-[var(--radius-m)] border border-rule bg-surface p-5 text-ink"
            >
              <span className="text-[length:var(--text-step--1)] text-ink-muted">{d.theme === "light" ? "Light theme" : "Dark theme"}</span>
              <span className="font-display text-[1.2rem] font-semibold">{d.navName}</span>
              <span className="flex gap-2" aria-hidden="true">
                {["--surface", "--surface-raised", "--accent", "--accent-2", "--ink"].map((t) => (
                  <span key={t} className="size-7 rounded-full border border-rule" style={{ background: `var(${t})` }} />
                ))}
              </span>
              <span className="text-[0.92rem] font-semibold text-accent">{d.tagline ?? "Tagline awaiting approval"}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Motion tiers">
        <dl className="grid gap-4 sm:grid-cols-3">
          {[
            ["Reduced", "Reduced-motion or Save-Data. No load choreography, no parallax, no WebGL."],
            ["Lite", "Touch phones and low-memory devices. Light reveals; 3D only on tap."],
            ["Full", "Capable desktops and tablets. Scroll timelines, chromatic displacement, 3D."],
          ].map(([t, d]) => (
            <div key={t} className="border-l border-rule pl-4">
              <dt className="font-semibold">{t}</dt>
              <dd className="mt-1 text-[length:var(--text-step--1)] text-ink-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </Container>
  );
}
