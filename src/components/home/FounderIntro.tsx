import { ButtonLink, Container } from "@/components/design-system";
import { FOUNDER, QUALIFICATIONS } from "@/content/company";

const credentials = QUALIFICATIONS.flatMap((q) =>
  q.credentials.map((c) => ({ credential: c, source: q.institution })),
);

export function FounderIntro() {
  return (
    <section id="founder" aria-labelledby="founder-title" className="scroll-mt-24 border-t border-rule py-20 lg:py-28">
      <Container className="grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center">
        <picture className="block max-w-[380px] overflow-hidden rounded-[var(--radius-m)] border border-rule">
          <source
            type="image/avif"
            srcSet="/images/founder/founder-studio-480.avif 480w, /images/founder/founder-studio-720.avif 720w"
            sizes="(min-width: 1024px) 380px, 90vw"
          />
          <img
            src="/images/founder/founder-studio-720.webp"
            srcSet="/images/founder/founder-studio-480.webp 480w, /images/founder/founder-studio-720.webp 720w"
            sizes="(min-width: 1024px) 380px, 90vw"
            width={720}
            height={720}
            loading="lazy"
            decoding="async"
            alt="Studio portrait of Bryson Brave Nyungu in a black blazer and white shirt."
            className="aspect-square w-full object-cover"
          />
        </picture>
        <div className="max-w-[40rem]">
          <h2 id="founder-title" className="font-display text-[length:var(--text-step-3)] font-semibold leading-[1.05] tracking-[-0.02em]">
            Turning knowledge, technology and innovation into real-world solutions.
          </h2>
          <p className="mt-6">
            <span className="block font-semibold">{FOUNDER.name}</span>
            <span className="block text-ink-muted">{FOUNDER.role}</span>
          </p>
          <p className="mt-3 text-ink-muted">{FOUNDER.biography[0]}</p>
          <ul className="mt-8 grid border-t border-rule text-[length:var(--text-step--1)]">
            {credentials.map(({ credential, source }) => (
              <li key={credential} className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-rule py-3">
                <span className="font-medium">{credential}</span>
                {source && <span className="text-ink-muted">{source}</span>}
              </li>
            ))}
          </ul>
          <ButtonLink href="/about#founder" variant="secondary" className="mt-8">
            Read the full biography
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
