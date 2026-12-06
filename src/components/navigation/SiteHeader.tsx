"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Container } from "@/components/design-system";
import { Logo } from "./Logo";

export interface HeaderViewer {
  firstName: string;
  isAdmin: boolean;
  isVendor: boolean;
  isProvider: boolean;
}

export interface HeaderProps {
  categories: { slug: string; name: string }[];
  viewer: HeaderViewer | null;
  cartCount: number;
  notificationCount: number;
}

const PRIMARY = [
  { href: "/shop", label: "Shop all" },
  { href: "/services", label: "Services" },
  { href: "/providers", label: "Find a provider" },
  { href: "/quotes/new", label: "Request a quote" },
  { href: "/knowledge", label: "Videos & guides" },
];

function SearchBox({ id }: { id: string }) {
  return (
    <form action="/search" role="search" className="relative w-full">
      <label htmlFor={id} className="sr-only">Search products, services and providers</label>
      <input
        id={id}
        name="q"
        type="search"
        placeholder="Search products, services and providers"
        className="h-11 w-full rounded-full border border-rule bg-surface-sunken pl-11 pr-4 text-[0.95rem] text-ink placeholder:text-ink-muted"
      />
      <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted">
        <circle cx="8.5" cy="8.5" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M13 13l5 5" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </form>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  if (n <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[0.7rem] font-bold leading-5 text-accent-ink">
      {n > 99 ? "99+" : n}
      <span className="sr-only"> {label}</span>
    </span>
  );
}

function AccountLinks({ viewer, stacked }: { viewer: HeaderViewer; stacked?: boolean }) {
  const links = [
    { href: "/account", label: "My account" },
    viewer.isVendor && { href: "/vendor", label: "Vendor dashboard" },
    viewer.isProvider && { href: "/provider", label: "Provider dashboard" },
    viewer.isAdmin && { href: "/admin", label: "Admin" },
  ].filter(Boolean) as { href: string; label: string }[];
  return (
    <ul className={stacked ? "grid gap-1" : "grid gap-1 p-2"}>
      {links.map((l) => (
        <li key={l.href}>
          <Link href={l.href} className="block rounded-[var(--radius-s)] px-3 py-2 hover:bg-surface-raised">{l.label}</Link>
        </li>
      ))}
      <li>
        <form action="/logout" method="post">
          <button className="w-full rounded-[var(--radius-s)] px-3 py-2 text-left hover:bg-surface-raised">Sign out</button>
        </form>
      </li>
    </ul>
  );
}

export function SiteHeader({ categories, viewer, cartCount, notificationCount }: HeaderProps) {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const accountRef = useRef<HTMLDetailsElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    dialogRef.current?.close();
    accountRef.current?.removeAttribute("open");
  }, [pathname]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const iconBtn = "relative inline-flex size-11 items-center justify-center rounded-full border border-rule hover:border-accent";

  return (
    <header
      className={`sticky top-0 z-40 border-b transition-colors duration-300 ${
        scrolled ? "border-rule bg-[color-mix(in_srgb,var(--surface)_88%,transparent)] backdrop-blur-md" : "border-transparent bg-surface"
      }`}
    >
      <Container className="flex h-[68px] items-center gap-4 lg:gap-8">
        <Logo height={34} className="-ml-2 shrink-0" />
        <div className="hidden flex-1 md:block">
          <SearchBox id="search-desktop" />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/sell" className="hidden whitespace-nowrap px-3 text-[0.9rem] font-semibold text-ink-muted hover:text-ink lg:inline">
            Sell on BMTech
          </Link>
          {viewer ? (
            <>
              <Link href="/account/notifications" className={iconBtn}>
                <span className="sr-only">Notifications</span>
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
                  <path d="M5 8a5 5 0 0110 0v4l1.5 2.5h-13L5 12zM8 17a2 2 0 004 0" fill="none" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                <Count n={notificationCount} label="unread" />
              </Link>
              <details ref={accountRef} className="relative hidden sm:block">
                <summary className="flex h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-rule px-4 text-[0.9rem] font-semibold hover:border-accent">
                  {viewer.firstName}
                  <svg aria-hidden="true" viewBox="0 0 10 6" className="size-2.5"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                </summary>
                <div className="absolute right-0 mt-2 w-56 rounded-[var(--radius-m)] border border-rule bg-surface-raised text-[0.92rem] shadow-2xl">
                  <AccountLinks viewer={viewer} />
                </div>
              </details>
            </>
          ) : (
            <Link href="/login" className="hidden h-11 items-center rounded-full border border-rule px-4 text-[0.9rem] font-semibold hover:border-accent sm:inline-flex">
              Sign in
            </Link>
          )}
          <Link href="/cart" className={iconBtn}>
            <span className="sr-only">Cart</span>
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
              <path d="M2 3h2.5l2 10h9l1.8-7H5.6M8 17.5a.5.5 0 100-1 .5.5 0 000 1zm7 0a.5.5 0 100-1 .5.5 0 000 1z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            <Count n={cartCount} label="items in cart" />
          </Link>
          <button type="button" onClick={() => dialogRef.current?.showModal()} className={`${iconBtn} lg:hidden`} aria-haspopup="dialog" aria-controls="mobile-menu">
            <span className="sr-only">Open menu</span>
            <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><path d="M0 1h18M4 6h14M0 11h18" stroke="currentColor" strokeWidth="1.6" /></svg>
          </button>
        </div>
      </Container>
      <Container className="pb-3 md:hidden">
        <SearchBox id="search-mobile" />
      </Container>
      <nav aria-label="Marketplace" className="hidden border-t border-rule lg:block">
        <Container className="flex h-11 items-center gap-1 overflow-x-auto text-[0.88rem]">
          {PRIMARY.map((l) => (
            <Link key={l.href} href={l.href} aria-current={isActive(l.href) ? "page" : undefined}
              className="whitespace-nowrap rounded-full px-3 py-1.5 font-semibold text-ink hover:bg-surface-raised aria-[current=page]:bg-surface-raised">
              {l.label}
            </Link>
          ))}
          <span aria-hidden="true" className="mx-2 h-4 w-px bg-rule" />
          {categories.map((c) => (
            <Link key={c.slug} href={`/c/${c.slug}`} aria-current={isActive(`/c/${c.slug}`) ? "page" : undefined}
              className="whitespace-nowrap rounded-full px-3 py-1.5 text-ink-muted hover:text-ink aria-[current=page]:text-ink">
              {c.name}
            </Link>
          ))}
          <Link href="/about" className="ml-auto whitespace-nowrap px-3 py-1.5 text-ink-muted hover:text-ink">About BMTech</Link>
        </Container>
      </nav>

      <dialog
        id="mobile-menu"
        ref={dialogRef}
        aria-label="Menu"
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-md overflow-y-auto overscroll-contain bg-[var(--bm-obsidian)] p-0 text-[var(--bm-white)] backdrop:bg-black/60 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
      >
        <div className="flex min-h-full flex-col gap-6 px-6 pb-8">
          <div className="flex h-[68px] items-center justify-between">
            <Logo height={36} className="-ml-2" />
            <button type="button" onClick={() => dialogRef.current?.close()} className="inline-flex size-11 items-center justify-center rounded-full border border-[#2c2f38]">
              <span className="sr-only">Close menu</span>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
          </div>
          <ul className="grid text-[1.05rem] font-semibold">
            {PRIMARY.map((l) => (
              <li key={l.href} className="border-b border-[#23262e]"><Link href={l.href} className="block py-3.5">{l.label}</Link></li>
            ))}
            <li className="border-b border-[#23262e]"><Link href="/sell" className="block py-3.5">Sell on BMTech</Link></li>
          </ul>
          {categories.length > 0 && (
            <div>
              <h2 className="mb-2 text-[0.85rem] text-[#a9aeb8]">Categories</h2>
              <ul className="grid gap-1">
                {categories.map((c) => <li key={c.slug}><Link href={`/c/${c.slug}`} className="block py-2">{c.name}</Link></li>)}
              </ul>
            </div>
          )}
          <div className="mt-auto">
            {viewer ? <AccountLinks viewer={viewer} stacked /> : (
              <div className="grid gap-3">
                <Link href="/login" className="flex min-h-12 items-center justify-center rounded-full bg-[#7354ff] font-semibold text-white">Sign in</Link>
                <Link href="/register" className="flex min-h-12 items-center justify-center rounded-full border border-[#3a3e48] font-semibold">Create an account</Link>
              </div>
            )}
            <Link href="/about" className="mt-4 block text-[0.95rem] text-[#a9aeb8]">About BMTech and the founder</Link>
          </div>
        </div>
      </dialog>
    </header>
  );
}
