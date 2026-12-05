/**
 * Founder portrait inside the angled "prism" mask with a chromatic edge.
 * The real photograph is shown unaltered; the effect lives only in the rim
 * layers behind it, never on the face.
 */
const PRISM = "polygon(14% 0, 100% 0, 100% 86%, 86% 100%, 0 100%, 0 14%)";

export function FounderPrism() {
  return (
    <figure className="mx-auto w-full max-w-[460px]" data-prism>
      <div className="relative">
      <div aria-hidden="true" className="absolute inset-0">
        <div data-rim="a" data-reveal className="absolute inset-0 translate-x-[-5px] translate-y-[3px] bg-[var(--chroma-a)] opacity-75" style={{ clipPath: PRISM }} />
      </div>
      <div aria-hidden="true" className="absolute inset-0">
        <div data-rim="b" data-reveal className="absolute inset-0 translate-x-[5px] translate-y-[-3px] bg-[var(--chroma-b)] opacity-65" style={{ clipPath: PRISM }} />
      </div>
      <div data-portrait data-reveal className="relative aspect-[4/5] overflow-hidden bg-graphite" style={{ clipPath: PRISM }}>
        <picture>
          <source
            type="image/avif"
            srcSet="/images/founder/founder-hero-480.avif 480w, /images/founder/founder-hero-720.avif 720w, /images/founder/founder-hero-900.avif 900w"
            sizes="(min-width: 1024px) 460px, 86vw"
          />
          <img
            src="/images/founder/founder-hero-720.webp"
            srcSet="/images/founder/founder-hero-480.webp 480w, /images/founder/founder-hero-720.webp 720w, /images/founder/founder-hero-900.webp 900w"
            sizes="(min-width: 1024px) 460px, 86vw"
            width={900}
            height={1125}
            alt="Bryson Brave Nyungu, founder of BMTech, in a black polo shirt, resting his chin on his hand."
            fetchPriority="high"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </picture>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent_55%,color-mix(in_srgb,var(--bm-obsidian)_70%,transparent))]"
        />
      </div>
      </div>
      <figcaption className="mt-5 flex items-baseline justify-between gap-4 text-[length:var(--text-step--1)]">
        <span className="font-semibold text-ink">Bryson Brave Nyungu</span>
        <span className="text-ink-muted">Founder & CEO, BMTech</span>
      </figcaption>
    </figure>
  );
}
