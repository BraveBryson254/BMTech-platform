import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "@fontsource-variable/unbounded";
import "@fontsource-variable/manrope";
import "@fontsource-variable/newsreader";
import "./globals.css";
import { Header } from "@/components/navigation/Header";
import { SiteFooter } from "@/components/navigation/SiteFooter";
import { MOTION_BOOT_SCRIPT } from "@/lib/motion-tier";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "BMTech Marketplace — orthotics, prosthetics, mobility and medical equipment",
    template: "%s · BMTech",
  },
  description:
    "Kenya's marketplace for orthotics, prosthetics, mobility, rehabilitation and medical equipment, with verified healthcare professionals, bookings and quotations.",
};

export const viewport: Viewport = {
  themeColor: "#07080c",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Set by src/proxy.ts; reading it also makes every page render per request.
  const nonce = process.env.STATIC_PREVIEW === "1" ? undefined : ((await headers()).get("x-nonce") ?? undefined);
  return (
    <html lang="en-KE" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: MOTION_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Header />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
