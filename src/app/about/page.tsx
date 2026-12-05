import type { Metadata } from "next";
import { Breadcrumbs, ButtonLink, Container } from "@/components/design-system";
import { COMPANY, FOUNDER, QUALIFICATIONS } from "@/content/company";

export const metadata: Metadata = {
  title: "About BMTech",
  description: `${COMPANY.positioning} Founded by ${FOUNDER.name}.`,
};

const sectionTitle = "font-display text-[length:var(--text-step-3)] font-semibold leading-[1.08] tracking-[-0.02em]";

export default function AboutPage() {
  return (
    <>
      <section className="relative isolate overflow-hidden">
        <Container className="grid gap-10 pb-16 pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:pb-24 lg:pt-14">
          <div>
            <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "About" }]} />
            <h1 className="mt-10 font-display text-[length:var(--text-step-4)] font-semibold leading-[1.02] tracking-[-0.03em]">
              About BMTech
            </h1>
            <p className="mt-6 max-w-[34rem] text-[length:var(--text-step-1)] text-ink-muted">{COMPANY.positioning}</p>
          </div>
          <picture className="block">
            <img
              src="/brand/bmtech-logo-900.webp"
              srcSet="/brand/bmtech-logo-900.webp 900w, /brand/bmtech-logo-1774.webp 1774w"
              sizes="(min-width: 1024px) 680px, 100vw"
              width={1774}
              height={887}
              alt="BMTech logo: the BM monogram, the BMTech wordmark and the line Innovate, Engineer, Empower, over a globe, with icons for healthcare, mobility, software, electrical, trading and learning."
              fetchPriority="high"
              className="h-auto w-full"
            />
          </picture>
        </Container>
      </section>

      <Container className="grid gap-20 pb-24">
        <section aria-labelledby="who-title" className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <h2 id="who-title" className={sectionTitle}>Who we are</h2>
          <div className="grid max-w-[42rem] gap-4 text-ink-muted">
            {COMPANY.whoWeAre.map((p) => <p key={p}>{p}</p>)}
          </div>
        </section>

        <section aria-label="Vision and mission" className="grid gap-px overflow-hidden rounded-[var(--radius-m)] border border-rule bg-[var(--rule)] md:grid-cols-2">
          {[
            ["Vision", COMPANY.vision],
            ["Mission", COMPANY.mission],
          ].map(([title, text]) => (
            <div key={title} className="bg-surface p-8 lg:p-10">
              <h2 className="text-[length:var(--text-step-1)] font-semibold text-accent">{title}</h2>
              <p className="mt-4 text-[length:var(--text-step-1)] leading-snug">{text}</p>
            </div>
          ))}
        </section>

        <section aria-labelledby="values-title" className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <h2 id="values-title" className={sectionTitle}>Core values</h2>
          <dl className="grid border-t border-rule">
            {COMPANY.values.map((v) => (
              <div key={v.name} className="grid gap-1 border-b border-rule py-4 sm:grid-cols-[12rem_1fr] sm:gap-6">
                <dt className="font-semibold">{v.name}</dt>
                <dd className="text-ink-muted">{v.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="founder" aria-labelledby="founder-title" className="grid scroll-mt-24 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <picture className="block max-w-[360px] overflow-hidden rounded-[var(--radius-m)] border border-rule">
              <source
                type="image/avif"
                srcSet="/images/founder/founder-studio-480.avif 480w, /images/founder/founder-studio-720.avif 720w"
                sizes="(min-width: 1024px) 360px, 90vw"
              />
              <img
                src="/images/founder/founder-studio-720.webp"
                srcSet="/images/founder/founder-studio-480.webp 480w, /images/founder/founder-studio-720.webp 720w"
                sizes="(min-width: 1024px) 360px, 90vw"
                width={720}
                height={720}
                loading="lazy"
                alt="Studio portrait of Bryson Brave Nyungu in a black blazer and white shirt."
                className="aspect-square w-full object-cover"
              />
            </picture>
            <h2 id="founder-title" className="mt-6 font-display text-[length:var(--text-step-2)] font-semibold">
              {FOUNDER.name}
            </h2>
            <p className="mt-1 text-ink-muted">{FOUNDER.role}</p>
          </div>
          <div className="max-w-[42rem]">
            <div className="grid gap-4 text-ink-muted">
              {FOUNDER.biography.map((p) => <p key={p}>{p}</p>)}
            </div>
            <blockquote className="mt-8 border-l-2 border-accent pl-5 text-[length:var(--text-step-1)] font-medium">
              His vision is simple: {FOUNDER.vision.charAt(0).toLowerCase() + FOUNDER.vision.slice(1)}
            </blockquote>
          </div>
        </section>

        <section aria-labelledby="quals-title" className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <h2 id="quals-title" className={sectionTitle}>Academic qualifications and technical training</h2>
          <div className="grid gap-10">
            {QUALIFICATIONS.map((q) => (
              <article key={q.area} className="border-t border-rule pt-6">
                <h3 className="text-[length:var(--text-step-1)] font-semibold">{q.area}</h3>
                {q.institution && <p className="mt-1 text-ink-muted">{q.institution}</p>}
                {q.credentials.length > 0 && (
                  <ul className="mt-4 grid gap-1 font-medium">
                    {q.credentials.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                )}
                <ul className="mt-4 flex flex-wrap gap-2">
                  {q.foundation.map((f) => (
                    <li key={f} className="rounded-full border border-rule px-3 py-1 text-[length:var(--text-step--1)] text-ink-muted">
                      {f}
                    </li>
                  ))}
                </ul>
                {q.note && <p className="mt-4 text-[length:var(--text-step--1)] text-ink-muted">{q.note}</p>}
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="direction-title" className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <h2 id="direction-title" className={sectionTitle}>Long-term direction</h2>
          <div>
            <p className="max-w-[42rem] text-ink-muted">{COMPANY.direction}</p>
            <ol className="mt-8 grid border-t border-rule">
              {COMPANY.pillars.map((p, i) => (
                <li key={p.name} className="grid grid-cols-[2.5rem_1fr] gap-4 border-b border-rule py-4">
                  <span className="font-display text-accent">{i + 1}</span>
                  <span>
                    <span className="font-semibold">{p.name}.</span> <span className="text-ink-muted">{p.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="promise-title" className="rounded-[var(--radius-m)] border border-rule p-8 lg:p-12">
          <h2 id="promise-title" className="text-[length:var(--text-step-1)] font-semibold text-accent">The BMTech promise</h2>
          <p className="mt-4 max-w-[46rem] font-display text-[length:var(--text-step-2)] leading-tight">{COMPANY.promise}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/contact">Contact BMTech</ButtonLink>
            <ButtonLink href="/#divisions" variant="secondary">Explore the divisions</ButtonLink>
          </div>
        </section>
      </Container>
    </>
  );
}
