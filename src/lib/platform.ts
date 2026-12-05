import type { ServiceArea } from "./divisions";

/**
 * Platform layer from the founder's corporate profile: services that connect clients with
 * other vendors and professionals. The healthcare provider network lives on /healthcare.
 */
export type PlatformSlug = "marketplace" | "professional-services";

export interface PlatformArea extends ServiceArea {
  slug: PlatformSlug;
  /** What participants on the supply side can do; shown as a second call to action. */
  joinLabel: string;
}

export const PLATFORM: readonly PlatformArea[] = [
  {
    slug: "marketplace",
    href: "/shop",
    navName: "Marketplace",
    fullName: "Marketplace & Commerce",
    tagline: null,
    summary: "Connecting buyers, sellers, suppliers, and businesses through digital commerce.",
    joinLabel: "Become a vendor",
    services: [
      {
        title: "Buying",
        items: [
          "Online product marketplace",
          "Fixed-price product purchases",
          "Request-for-quotation (RFQ) services",
          "Product comparison and discovery",
          "Digital order management",
        ],
        note: "The marketplace will support both direct purchases and quotation-based transactions, allowing customers to purchase listed products or request customised offers from suppliers.",
      },
      {
        title: "Selling and sourcing",
        items: [
          "Vendor and supplier registration",
          "Product and service listings",
          "Supplier discovery",
          "Business-to-consumer commerce",
          "Business-to-business transactions",
          "Business procurement solutions",
        ],
      },
    ],
  },
  {
    slug: "professional-services",
    href: "/services",
    navName: "Professional services",
    fullName: "Professional Services",
    tagline: null,
    summary: "Connecting clients with skilled professionals and service providers.",
    joinLabel: "List your services",
    services: [
      {
        title: "Consultancy",
        items: [
          "Business consultancy",
          "Software and technology consultancy",
          "Technical consultancy",
          "Project consultancy",
          "Corporate and institutional service solutions",
        ],
      },
      {
        title: "Finding and booking professionals",
        items: [
          "Professional service listings",
          "Professional-client connections",
          "Service bookings",
          "Quotation management",
          "Electrical technical services and repairs, subject to applicable licensing",
        ],
      },
    ],
  },
];

export function getPlatformArea(slug: PlatformSlug): PlatformArea {
  const area = PLATFORM.find((a) => a.slug === slug);
  if (!area) throw new Error(`Unknown platform area: ${slug}`);
  return area;
}
