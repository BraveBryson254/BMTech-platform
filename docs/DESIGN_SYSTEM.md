# Design system: Chromatic Flow

Live reference: `/design-system` (noindex). Tokens live in `src/app/globals.css`.

## Colour

| Token | Hex | Role |
|---|---|---|
| `--bm-obsidian` | #07080c | Page background |
| `--bm-graphite` | #1a1c22 | Raised surfaces |
| `--bm-midnight` | #0b1230 | Deep sections, Electrical |
| `--bm-violet` | #7c5cff | Brand colour (decorative, glows) |
| `--bm-cobalt` | #2f5bff | Links, Healthcare |
| `--bm-cyan` | #3fe0f0 | Chromatic edge, focus ring |
| `--bm-silver` | #c9cdd4 | Secondary text, rules |
| `--bm-champagne` | #d8c49a | Premium detail, Forex |
| `--bm-white` | #f2f3f6 | Text on dark |

Semantic tokens components use: `--surface`, `--surface-raised`, `--surface-sunken`, `--ink`,
`--ink-muted`, `--rule`, `--accent`, `--accent-2`, `--accent-ink`, `--focus`, `--chroma-a`, `--chroma-b`.

**Accessibility adjustment:** white text on `#7c5cff` measures 4.35:1, under WCAG AA. The interactive
accent (`--accent`) is therefore `#7354ff` (4.73:1 with white; 4.2:1 against obsidian). Mobility keeps
its lighter `#8b6dff` with a dark button label (`#0e0a24`). `tests/unit/contrast.test.ts` checks
every theme: body and muted text ≥ 4.5:1, button label ≥ 4.5:1, accent on surface ≥ 3:1.

## Division environments

| Division | Theme | Accent |
|---|---|---|
| Healthcare & Orthopaedics | Light, clinical | #2547e8 |
| Mobility | Dark graphite | #8b6dff + silver |
| Software Engineering & AI | Dark obsidian | #7354ff + cyan |
| Electrical & Device Repairs | Midnight | Amber #f2a93b |
| Forex Academy | Deep navy | Emerald #1fbf7a + champagne |
| Knowledge Hub | Light cream (#f4efe6) | Ink #1f2024 |

## Type

- **Unbounded** (display), **Manrope** (UI and body), **Newsreader** (long-form Knowledge Hub reading).
- Fluid scale `--text-step--1` … `--text-step-5`; step-5 is `clamp(2.3rem, 1rem + 3.6vw, 4.4rem)`.

## Components (Phase 1)

| Component | Notes |
|---|---|
| `Button`, `ButtonLink` | primary / secondary / quiet; optional magnetic hover (mouse only, off with reduced motion) |
| `Price` | the only way to show money; renders all six pricing models, tax note and "Provisional price" badge |
| `Badge` | neutral, accent, provisional, awaiting |
| `Field` | label, hint and error wired via `aria-describedby` |
| `AwaitingConfiguration` | dashed `role="status"` box for content not yet supplied |
| `Breadcrumbs`, `Container` (max 1320px) | layout |

Deferred until a phase needs them: Select, DatePicker, Dialog (beyond the menu), Tabs, Toast.

## Brand marks

Source: the founder's violet/cobalt/silver logo (chosen over the gold "BMT" alternative because it matches the
Chromatic Flow palette). It is a raster with soft transparent edges, designed for dark surfaces.

| Asset | Use |
|---|---|
| `public/brand/bmtech-lockup-{48,96,144}.webp` | `Logo` component: mark + wordmark, header and footer (dark shell only) |
| `public/brand/bmtech-logo-{900,1774}.webp` | Full lockup with globe, tagline and division icons: About page |
| `src/app/icon.png`, `apple-icon.png`, `favicon.ico` | BM mark on obsidian |
| `src/app/opengraph-image.png` | Share image, 1200×630 |

A vector (SVG) master is still needed for print, light backgrounds and crisp small sizes.
