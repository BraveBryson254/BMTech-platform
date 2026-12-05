"use client";

import Link from "next/link";
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { DIVISIONS } from "@/lib/divisions";
import { Container } from "@/components/design-system";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * The six divisions joined by the "flow line": one continuous path that
 * draws once when the band enters view (skipped under reduced motion).
 */
export function DivisionBand() {
  const scope = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          "[data-flow]",
          { strokeDashoffset: 1 },
          {
            strokeDashoffset: 0,
            duration: 1.6,
            ease: "power2.inOut",
            scrollTrigger: { trigger: scope.current, start: "top 75%", once: true },
          },
        );
        gsap.fromTo(
          "[data-node]",
          { scale: 0 },
          {
            scale: 1,
            duration: 0.5,
            ease: "back.out(2)",
            stagger: 0.18,
            delay: 0.2,
            scrollTrigger: { trigger: scope.current, start: "top 75%", once: true },
          },
        );
      });
      return () => mm.revert();
    },
    { scope },
  );

  return (
    <section ref={scope} id="divisions" aria-labelledby="divisions-title" className="scroll-mt-24 border-t border-rule py-20 lg:py-28">
      <Container>
        <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr] lg:items-end">
          <h2 id="divisions-title" className="font-display text-[length:var(--text-step-3)] font-semibold leading-[1.05] tracking-[-0.02em]">
            Six disciplines, one standard of work.
          </h2>
          <p className="max-w-[34rem] text-ink-muted lg:justify-self-end">
            Each division has its own specialists, services and prices. They share one booking, quotation and payment
            system, so working with BMTech feels the same wherever you start.
          </p>
        </div>

        <div className="relative mt-14">
          {/* Flow line: horizontal on desktop, vertical on mobile. */}
          <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-[11px] hidden h-[2px] w-full lg:block" preserveAspectRatio="none" viewBox="0 0 100 2">
            <defs>
              <linearGradient id="flow-h" gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0">
                {DIVISIONS.map((d, i) => (
                  <stop key={d.slug} offset={i / (DIVISIONS.length - 1)} stopColor={d.accent} />
                ))}
              </linearGradient>
            </defs>
            <path data-flow d="M0 1H100" pathLength={1} strokeDasharray="1" stroke="url(#flow-h)" strokeWidth="2" />
          </svg>
          <svg aria-hidden="true" className="pointer-events-none absolute left-[5px] top-0 h-full w-[2px] lg:hidden" preserveAspectRatio="none" viewBox="0 0 2 100">
            <defs>
              <linearGradient id="flow-v" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="100">
                {DIVISIONS.map((d, i) => (
                  <stop key={d.slug} offset={i / (DIVISIONS.length - 1)} stopColor={d.accent} />
                ))}
              </linearGradient>
            </defs>
            <path data-flow d="M1 0V100" pathLength={1} strokeDasharray="1" stroke="url(#flow-v)" strokeWidth="2" />
          </svg>

          <ul className="grid gap-2 lg:grid-cols-6 lg:gap-0">
            {DIVISIONS.map((d) => (
              <li key={d.slug} className="relative">
                <Link
                  href={d.href}
                  className="group relative flex h-full gap-5 rounded-[var(--radius-m)] py-3 pr-3 outline-offset-4 lg:flex-col lg:gap-6 lg:px-4 lg:py-0 lg:pb-6"
                  style={{ ["--d" as string]: d.accent }}
                >
                  <span
                    data-node
                    aria-hidden="true"
                    className="relative z-10 mt-1.5 size-3 shrink-0 rounded-full ring-4 ring-[var(--surface)] transition-transform duration-300 group-hover:scale-150 lg:mt-1.5"
                    style={{ background: d.accent }}
                  />
                  <span className="grid gap-2">
                    <span className="text-[1.05rem] font-semibold leading-snug transition-colors group-hover:text-[var(--d)]">
                      {d.navName}
                    </span>
                    {d.tagline && (
                      <span className="text-[0.95rem] font-medium leading-snug text-ink">{d.tagline}</span>
                    )}
                    <span className="text-[length:var(--text-step--1)] leading-relaxed text-ink-muted">{d.summary}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -z-10 rounded-[var(--radius-m)] opacity-0 transition-opacity duration-300 group-hover:opacity-100 [background:linear-gradient(180deg,color-mix(in_srgb,var(--d)_14%,transparent),transparent_80%)]"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}
