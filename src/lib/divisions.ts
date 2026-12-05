/**
 * BMTech structure (combined model, approved Phase 2):
 * - six specialist divisions (this file): what BMTech delivers;
 * - a platform layer (platform.ts): marketplace, professional services and the
 *   healthcare provider network that connect clients with other providers.
 *
 * Names and taglines come from the approved specification; the Knowledge Hub tagline
 * and the "network"/profile service items come from the founder's corporate profile.
 * Service items are names only: scope, price model and duration arrive with the catalogue.
 */

export interface ServiceGroup {
  title: string;
  items: readonly string[];
  /** Compliance or scope note shown under the group, as supplied. */
  note?: string;
}

export interface ServiceArea {
  slug: string;
  href: `/${string}`;
  /** Short name for navigation. */
  navName: string;
  /** Full name for page titles. */
  fullName: string;
  tagline: string | null;
  summary: string;
  services: readonly ServiceGroup[];
}

export type DivisionSlug =
  | "healthcare"
  | "mobility"
  | "technology-ai"
  | "electrical"
  | "forex-academy"
  | "knowledge";

export interface Division extends ServiceArea {
  slug: DivisionSlug;
  /** Accent used for this division's node in shared (brand-shell) views. */
  accent: string;
  theme: "light" | "dark";
}

const CLINICAL_NOTE =
  "Clinical services will be delivered by appropriately qualified and licensed healthcare professionals and facilities.";

export const DIVISIONS: readonly Division[] = [
  {
    slug: "healthcare",
    href: "/healthcare",
    navName: "Healthcare",
    fullName: "Healthcare & Orthopaedics",
    tagline: "Restore movement. Relieve pain. Rebuild confidence.",
    summary: "Orthopaedic consultations, wound care, sprain and fracture management, at home or online.",
    services: [
      {
        title: "Orthopaedic care",
        items: ["Orthopaedic consultations", "Wound care", "Sprain management", "Fracture management", "Home visits", "Online consultations"],
        note: CLINICAL_NOTE,
      },
      {
        title: "Healthcare network",
        items: [
          "Online medical appointment booking",
          "Doctor and specialist discovery",
          "Clinic and hospital directories",
          "Medical appointment coordination",
          "Orthopaedic and rehabilitation service discovery",
          "Healthcare provider registration",
          "Digital healthcare service coordination",
          "Healthcare educational resources",
        ],
      },
    ],
    accent: "#4f7bff",
    theme: "light",
  },
  {
    slug: "mobility",
    href: "/mobility",
    navName: "Mobility",
    fullName: "Orthotics, Prosthetics & Mobility Engineering",
    tagline: "Engineering independence. Restoring mobility.",
    summary: "Prosthetics, orthotics and assistive devices, from assessment and fitting to repair.",
    services: [
      {
        title: "Devices and fitting",
        items: ["Prosthetics", "Orthotics", "Assistive devices", "Assessment and fitting", "Device repair"],
        note: CLINICAL_NOTE,
      },
      {
        title: "Information and discovery",
        items: ["Orthotics and prosthetics service discovery", "Assistive technology information"],
      },
    ],
    accent: "#8b6dff",
    theme: "dark",
  },
  {
    slug: "technology-ai",
    href: "/technology-ai",
    navName: "Technology & AI",
    fullName: "Software Engineering & Artificial Intelligence",
    tagline: "Intelligence meets innovation.",
    summary: "Software, AI automation, AI music and marketing, and algorithmic trading systems.",
    services: [
      {
        title: "Software and AI",
        items: [
          "Custom software development",
          "Website and web application development",
          "Mobile application development",
          "AI-powered solutions and integrations",
          "AI music and marketing",
          "Business process automation",
          "Enterprise software solutions",
          "Database design and management",
          "API development and integrations",
          "Digital transformation solutions",
        ],
      },
      {
        title: "Trading technology",
        items: ["Algorithmic trading systems", "Trading technology and financial software development"],
      },
      {
        title: "Support and advice",
        items: ["Technical consultancy", "IT systems maintenance and support"],
      },
    ],
    accent: "#3fe0f0",
    theme: "dark",
  },
  {
    slug: "electrical",
    href: "/electrical",
    navName: "Electrical",
    fullName: "Electrical Services & Device Repairs",
    tagline: "Power. Security. Connectivity.",
    summary: "Electrical installation, CCTV, and laptop and phone repair.",
    services: [
      {
        title: "Electrical",
        items: ["Electrical installation", "Electrical technical services and repairs", "CCTV"],
        note: "Electrical work is carried out subject to applicable licensing.",
      },
      { title: "Device repairs", items: ["Laptop repair", "Phone repair"] },
    ],
    accent: "#f2a93b",
    theme: "dark",
  },
  {
    slug: "forex-academy",
    href: "/forex-academy",
    navName: "Forex Academy",
    fullName: "Forex Trading Education & Algorithmic Trading",
    tagline: "Trade with knowledge. Manage risk. Build discipline.",
    summary: "Structured Forex courses, coaching and trading psychology. Education, not investment advice.",
    services: [
      {
        title: "Education",
        items: [
          "Forex trading education and market analysis",
          "ICT, SMC and MSNR trading methodologies",
          "Trading psychology and risk management education",
        ],
        note: "Education only, not investment advice. Trading carries risk of loss.",
      },
    ],
    accent: "#1fbf7a",
    theme: "dark",
  },
  {
    slug: "knowledge",
    href: "/knowledge",
    navName: "Knowledge Hub",
    fullName: "Knowledge Hub",
    tagline: "Knowledge that empowers. Innovation that transforms.",
    summary: "Articles, videos and community discussion across every BMTech discipline.",
    services: [
      {
        title: "Learning",
        items: [
          "Software engineering and programming education",
          "Artificial intelligence and emerging technologies",
          "Healthcare and rehabilitation technology education",
          "Orthotics and prosthetics educational resources",
          "Electrical technology and practical technical education",
          "Forex trading education and market analysis",
          "ICT, SMC and MSNR trading methodologies",
          "Trading psychology and risk management education",
          "Entrepreneurship and business development",
          "Digital skills development",
        ],
      },
      {
        title: "Publishing",
        items: ["Research, articles, tutorials and publications", "Professional development and technical learning resources"],
      },
    ],
    accent: "#d8c49a",
    theme: "light",
  },
] as const;

export function getDivision(slug: DivisionSlug): Division {
  const division = DIVISIONS.find((d) => d.slug === slug);
  if (!division) throw new Error(`Unknown division: ${slug}`);
  return division;
}
