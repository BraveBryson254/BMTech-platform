import Link from "next/link";
import { DIVISIONS } from "@/lib/divisions";
import { PLATFORM } from "@/lib/platform";
import { COMPANY, CONTACT, SOCIAL, whatsappUrl } from "@/content/company";
import { Container } from "@/components/design-system";
import { Logo } from "./Logo";

const linkClass = "hover:text-ink";

export function SiteFooter() {
  return (
    <footer className="relative mt-auto overflow-hidden border-t border-rule bg-surface-sunken">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--chroma-a),var(--chroma-b),transparent)] opacity-70"
      />
      <Container className="grid gap-12 py-16 md:grid-cols-2 lg:grid-cols-[1.3fr_1fr_0.8fr_1fr]">
        <div className="grid content-start gap-5">
          <Logo height={52} className="-ml-3" />
          <p className="max-w-sm text-[length:var(--text-step--1)] text-ink-muted">{COMPANY.positioning}</p>
        </div>
        <nav aria-label="Footer divisions">
          <h2 className="mb-4 text-[0.95rem] font-semibold">Divisions</h2>
          <ul className="grid gap-2.5 text-[length:var(--text-step--1)] text-ink-muted">
            {DIVISIONS.map((d) => (
              <li key={d.slug}>
                <Link href={d.href} className={linkClass}>
                  {d.fullName}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Platform and company">
          <h2 className="mb-4 text-[0.95rem] font-semibold">Platform &amp; company</h2>
          <ul className="grid gap-2.5 text-[length:var(--text-step--1)] text-ink-muted">
            {PLATFORM.map((p) => (
              <li key={p.slug}>
                <Link href={p.href} className={linkClass}>
                  {p.fullName}
                </Link>
              </li>
            ))}
            <li><Link href="/about" className={linkClass}>About BMTech</Link></li>
            <li><Link href="/company" className={linkClass}>Our divisions</Link></li>
            <li><Link href="/sell" className={linkClass}>Sell on BMTech</Link></li>
            <li><Link href="/join/provider" className={linkClass}>Join as a healthcare provider</Link></li>
            <li><Link href="/about#founder" className={linkClass}>The founder</Link></li>
            <li><Link href="/contact" className={linkClass}>Contact</Link></li>
            <li><Link href="/services" className={linkClass}>Book a service</Link></li>
            <li><Link href="/quotes/new" className={linkClass}>Get a quote</Link></li>
          </ul>
        </nav>
        <div>
          <h2 className="mb-4 text-[0.95rem] font-semibold">Talk to BMTech</h2>
          <ul className="grid gap-2.5 text-[length:var(--text-step--1)] text-ink-muted">
            <li>
              <a href={`tel:${CONTACT.phoneE164}`} className={linkClass}>
                {CONTACT.phoneDisplay}
              </a>
            </li>
            <li>
              <a href={`mailto:${CONTACT.email}`} className={`${linkClass} break-all`}>
                {CONTACT.email}
              </a>
            </li>
            <li>
              <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className={linkClass}>
                WhatsApp {CONTACT.whatsappDisplay}
              </a>
            </li>
          </ul>
          <ul aria-label="Social media" className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[length:var(--text-step--1)] font-semibold">
            {SOCIAL.map((s) => (
              <li key={s.name}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
                  {s.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </Container>
      <Container className="flex flex-wrap justify-between gap-4 border-t border-rule py-6 text-[length:var(--text-step--1)] text-ink-muted">
        <p>© {process.env.NEXT_PUBLIC_BUILD_YEAR} BMTech</p>
        <p>Innovate. Engineer. Empower.</p>
      </Container>
    </footer>
  );
}
