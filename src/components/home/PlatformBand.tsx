import Link from "next/link";
import { Container } from "@/components/design-system";
import { COMPANY } from "@/content/company";
import { PLATFORM } from "@/lib/platform";

const LINKS = [
  ...PLATFORM.map((p) => ({ href: p.href, name: p.fullName, text: p.summary })),
  {
    href: "/healthcare#providers",
    name: "Healthcare network",
    text: "Connecting patients with doctors, specialists, clinics and hospitals through one booking system.",
  },
];

/** The platform layer: where BMTech connects clients with other vendors and professionals. */
export function PlatformBand() {
  return (
    <section aria-labelledby="platform-title" className="border-t border-rule py-20 lg:py-28">
      <Container>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
          <h2 id="platform-title" className="font-display text-[length:var(--text-step-3)] font-semibold leading-[1.05] tracking-[-0.02em]">
            One platform, connecting you to more.
          </h2>
          <p className="max-w-[36rem] text-ink-muted lg:justify-self-end">{COMPANY.ecosystem}</p>
        </div>
        <ul className="mt-12 grid border-t border-rule md:grid-cols-3">
          {LINKS.map((l) => (
            <li key={l.href} className="border-b border-rule md:border-b-0 md:border-r md:px-8 md:first:pl-0 md:last:border-r-0 md:last:pr-0">
              <Link href={l.href} className="group block h-full py-8">
                <span className="block text-[length:var(--text-step-1)] font-semibold group-hover:text-accent">{l.name}</span>
                <span className="mt-3 block text-ink-muted">{l.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
