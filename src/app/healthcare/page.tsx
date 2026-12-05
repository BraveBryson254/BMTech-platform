import type { Metadata } from "next";
import { ButtonLink } from "@/components/design-system";
import { DivisionShell } from "@/components/divisions/DivisionShell";
import { getDivision } from "@/lib/divisions";

const division = getDivision("healthcare");

export const metadata: Metadata = {
  title: division.fullName,
  description: division.summary,
};

export default function HealthcarePage() {
  return (
    <DivisionShell slug="healthcare">
      <section
        id="providers"
        aria-labelledby="providers-title"
        className="grid scroll-mt-24 gap-6 rounded-[var(--radius-m)] border border-rule bg-surface-raised p-8 md:grid-cols-[1fr_auto] md:items-center lg:p-10"
      >
        <div className="max-w-[40rem]">
          <h2 id="providers-title" className="font-display text-[length:var(--text-step-2)] font-semibold">
            For doctors, clinics and specialists
          </h2>
          <p className="mt-3 text-ink-muted">
            The BMTech healthcare network connects patients, healthcare professionals, clinics, and other relevant
            providers through one booking system. Registered, licensed providers can apply to be listed.
          </p>
        </div>
        <ButtonLink href="/contact" variant="secondary">
          Register as a provider
        </ButtonLink>
      </section>
    </DivisionShell>
  );
}
