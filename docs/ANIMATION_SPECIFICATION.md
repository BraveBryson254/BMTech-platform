# Animation specification

## Motion tiers (`src/lib/motion-tier.ts`)

| Tier | When | Behaviour |
|---|---|---|
| reduced | `prefers-reduced-motion` or Save-Data | No load choreography, no parallax, no WebGL; content shown immediately |
| lite | touch phone (coarse pointer and ≤767px) or `deviceMemory` ≤ 4 | Short reveals; no WebGL; 3D only on tap (Phase 6) |
| full | capable desktops and tablets | Full choreography, scroll timelines, chromatic displacement (Phase 6) |

A pre-hydration script adds `motion-ok` to `<html>`, which hides `[data-reveal]` elements so they don't
flash before GSAP runs. A 2.5 s timer removes the class, so content can never stay hidden if JavaScript fails.
GSAP tweens use `fromTo(..., { autoAlpha: 1 })`, never `from`, so the end state is always visible.
Animations are scoped with `useGSAP` and `gsap.matchMedia`, so they revert on unmount and on preference change.

## Built in Phase 1

**Hero load sequence (one orchestrated moment):**
1. Headline lines rise out of a mask ("ONE VISION." / "MULTIPLE DIMENSIONS.", metallic gradient).
2. Founder portrait opens through the prism clip-path.
3. The two chromatic rims (violet `--chroma-a` at −5px, cyan `--chroma-b` at +5px) settle into offset.
4. Subhead, description and CTAs fade in.

**Chromatic Flow line:** the divisions band draws a gradient line through six division nodes when it enters
the viewport (horizontal ≥ lg, vertical below). It is drawn with `stroke-dashoffset` and fires once.
Gradients use `userSpaceOnUse`, because a zero-height bounding box made them invisible.

**Magnetic primary CTA:** pointer-follow on mouse only; disabled for touch and reduced motion.

## Not built yet

- WebGL chromatic displacement shader on images (Phase 6, full tier only, with a static fallback).
- Lenis smooth scroll (approved behind a feature flag; native scroll is the default).
- Division-specific ambient geometry and the mobility showroom 3D viewer (Phase 6).
