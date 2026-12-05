"use client";

import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ButtonLink, Container } from "@/components/design-system";
import { FounderPrism } from "./FounderPrism";

gsap.registerPlugin(useGSAP);

export function Hero() {
  const scope = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        tl.fromTo("[data-line]", { yPercent: 105, autoAlpha: 1 }, { yPercent: 0, autoAlpha: 1, duration: 1.1, stagger: 0.12 })
          .fromTo(
            "[data-portrait]",
            { clipPath: "polygon(14% 0, 14% 0, 14% 100%, 14% 100%, 0 100%, 0 14%)", autoAlpha: 1 },
            { clipPath: "polygon(14% 0, 100% 0, 100% 86%, 86% 100%, 0 100%, 0 14%)", autoAlpha: 1, duration: 1.3 },
            0.15,
          )
          .fromTo("[data-rim='a']", { x: -26, autoAlpha: 0 }, { x: -5, autoAlpha: 0.75, duration: 1.4 }, 0.45)
          .fromTo("[data-rim='b']", { x: 26, autoAlpha: 0 }, { x: 5, autoAlpha: 0.65, duration: 1.4 }, 0.45)
          .fromTo("[data-fade]", { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.9, stagger: 0.08 }, 0.55);
      });
      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set("[data-reveal], [data-line], [data-portrait], [data-rim], [data-fade]", { clearProps: "all", autoAlpha: 1 });
      });
      return () => mm.revert();
    },
    { scope },
  );

  return (
    <section ref={scope} aria-labelledby="hero-title" className="relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 right-[-20%] -z-10 h-[720px] w-[900px] rounded-full opacity-60 blur-[90px] [background:radial-gradient(closest-side,color-mix(in_srgb,var(--bm-violet)_55%,transparent),transparent_70%),radial-gradient(closest-side_at_70%_60%,color-mix(in_srgb,var(--bm-cobalt)_45%,transparent),transparent_70%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(var(--bm-silver)_1px,transparent_1px)] [background-size:100%_120px] [mask-image:linear-gradient(180deg,black,transparent_80%)]"
      />

      <Container className="grid items-center gap-14 pb-20 pt-10 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-16 lg:pb-28 lg:pt-16">
        <div className="max-w-[44rem]">
          <h1
            id="hero-title"
            className="font-display text-[length:var(--text-step-5)] font-semibold leading-[0.98] tracking-[-0.035em]"
          >
            <span className="block overflow-hidden pb-[0.06em]">
              <span data-line data-reveal className="block bg-[linear-gradient(100deg,var(--bm-white)_10%,var(--bm-silver)_40%,#c3b6ff_68%,var(--bm-cyan))] bg-clip-text text-transparent">ONE VISION.</span>
            </span>
            <span className="block overflow-hidden pb-[0.06em]">
              <span
                data-line
                data-reveal
                className="block bg-[linear-gradient(100deg,var(--bm-white)_10%,var(--bm-silver)_40%,#c3b6ff_68%,var(--bm-cyan))] bg-clip-text text-transparent"
              >
                MULTIPLE DIMENSIONS.
              </span>
            </span>
          </h1>

          <p data-fade data-reveal className="mt-8 text-[length:var(--text-step-1)] font-medium text-[var(--bm-silver)]">
            Medicine. Engineering. Technology. Artificial Intelligence. Financial Education.
          </p>
          <p data-fade data-reveal className="mt-4 max-w-[36rem] text-ink-muted">
            I combine knowledge, technical expertise and innovation to develop solutions that improve lives, solve
            problems and create opportunities.
          </p>

          <div data-fade data-reveal className="mt-10 flex flex-wrap items-center gap-3">
            <ButtonLink href="/services" magnetic>
              Book a service
            </ButtonLink>
            <ButtonLink href="#founder" variant="secondary">
              Explore my expertise
            </ButtonLink>
            <ButtonLink href="#divisions" variant="quiet" className="ml-2">
              Explore BMTech solutions
            </ButtonLink>
          </div>
        </div>

        <div className="lg:justify-self-end">
          <FounderPrism />
        </div>
      </Container>
    </section>
  );
}
