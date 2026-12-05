import type { ReactNode } from "react";
import type { ServiceArea } from "@/lib/divisions";
import { Breadcrumbs, ButtonLink, Container, ServiceList } from "@/components/design-system";

interface Action {
  label: string;
  href: string;
}

/**
 * Landing page for a division or platform area: heading, approved copy, grouped services,
 * and any area-specific sections passed as children. `division` applies a division theme.
 */
export function ServiceAreaPage({
  area,
  division,
  primary = { label: "Book a service", href: "/services" },
  secondary = { label: "Get a quote", href: "/quotes/new" },
  children,
}: {
  area: ServiceArea;
  division?: string;
  primary?: Action;
  secondary?: Action;
  children?: ReactNode;
}) {
  return (
    <div data-division={division} className="bg-surface text-ink">
      <section className="relative isolate overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-40 -top-56 -z-10 size-[640px] rounded-full opacity-50 blur-[90px] [background:radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_40%,transparent),transparent)]"
        />
        <Container className="pb-16 pt-10 lg:pb-24 lg:pt-14">
          <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: area.navName }]} />
          <h1 className="mt-10 max-w-[18ch] font-display text-[length:var(--text-step-4)] font-semibold leading-[1.02] tracking-[-0.03em]">
            {area.fullName}
          </h1>
          {area.tagline && <p className="mt-6 text-[length:var(--text-step-2)] font-medium text-accent">{area.tagline}</p>}
          <p className="mt-5 max-w-[40rem] text-ink-muted">{area.summary}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <ButtonLink href={primary.href} magnetic>
              {primary.label}
            </ButtonLink>
            <ButtonLink href={secondary.href} variant="secondary">
              {secondary.label}
            </ButtonLink>
          </div>
        </Container>
      </section>
      <Container className="grid gap-16 pb-20">
        <ServiceList groups={area.services} />
        {children}
      </Container>
    </div>
  );
}
