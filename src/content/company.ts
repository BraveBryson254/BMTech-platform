/**
 * Company and founder content, from "BMTech Corporate Profile, Founder Biography &
 * Business Divisions" supplied by the founder (Phase 2). Wording is kept as supplied;
 * only headings are set in sentence case. Do not add credentials that are not listed here.
 */

export const CONTACT = {
  phoneE164: "+254101509728",
  phoneDisplay: "+254 101 509 728",
  email: "bravebryson4@gmail.com",
  /** Same number as the voice line, confirmed by the founder. */
  whatsappE164: "+254101509728",
  whatsappDisplay: "+254 101 509 728",
} as const;

export const whatsappUrl = (e164: string = CONTACT.whatsappE164) => `https://wa.me/${e164.replace(/\D/g, "")}`;

/** Profile URLs with share-tracking parameters removed. */
export const SOCIAL = [
  { name: "Instagram", url: "https://www.instagram.com/dr_brave_bryson/" },
  { name: "TikTok", url: "https://www.tiktok.com/@dr_brave_bryson" },
  { name: "YouTube", url: "https://www.youtube.com/shorts/a-lZumNQ61A" },
] as const;

export const COMPANY = {
  name: "BMTech",
  positioning: "An integrated technology, healthcare, commerce and professional services ecosystem.",
  signature: "Connecting knowledge, technology, services and opportunity.",
  ecosystem:
    "BMTech is built to be more than a service provider. It is an ecosystem designed to connect solutions, people, and opportunities.",
  whoWeAre: [
    "BMTech is an integrated technology and professional services company established to connect people, businesses, and service providers through innovative digital solutions.",
    "The company is designed around a multi-division ecosystem that combines technology, healthcare, commerce, professional services, and education.",
    "Rather than operating as an ordinary technology company, BMTech seeks to create a central platform where individuals and organisations can discover services, access expertise, purchase products, book appointments, learn new skills, and connect with trusted providers.",
    "BMTech's approach is built around the belief that technology should not exist in isolation. It should make essential services more accessible, businesses more efficient, and knowledge more valuable.",
  ],
  vision:
    "To become a leading African-origin technology and services ecosystem, connecting people and businesses to innovative solutions, professional expertise, healthcare, commerce, and knowledge globally.",
  mission:
    "To simplify access to essential services and opportunities by building reliable, accessible, and innovative digital solutions that empower individuals, professionals, and businesses.",
  values: [
    { name: "Innovation", text: "Continuously developing practical solutions to real-world problems." },
    { name: "Integrity", text: "Operating with honesty, accountability, and transparency." },
    { name: "Accessibility", text: "Making services, expertise, and opportunities easier to access." },
    { name: "Excellence", text: "Maintaining high standards across all business divisions." },
    { name: "Trust", text: "Building lasting relationships with clients, partners, and service providers." },
    { name: "Empowerment", text: "Using technology and knowledge to create opportunities." },
    { name: "Continuous growth", text: "Embracing learning, research, and technological advancement." },
  ],
  pillars: [
    { name: "Technology", text: "Building the infrastructure that powers the ecosystem." },
    { name: "Healthcare", text: "Improving access to medical services and professional healthcare providers." },
    { name: "Commerce", text: "Simplifying transactions between buyers, sellers, and businesses." },
    { name: "Professional services", text: "Connecting expertise with people and organisations that need it." },
    { name: "Knowledge", text: "Making education, research, and practical skills accessible." },
  ],
  direction:
    "BMTech is designed to grow from a Kenyan-founded business into an internationally accessible digital ecosystem. The initial market focus is Kenya, with an architecture and business strategy designed to support international expansion.",
  promise:
    "To make technology useful, healthcare accessible, commerce simpler, professional expertise discoverable, and knowledge empowering.",
} as const;

export const FOUNDER = {
  name: "Bryson Brave Nyungu",
  role: "Founder & Chief Executive Officer",
  summary:
    "A multidisciplinary technology entrepreneur, healthcare technology specialist, software developer, and financial markets practitioner.",
  vision:
    "To turn knowledge, technology, and expertise into solutions that improve lives, empower businesses, and create opportunities.",
  biography: [
    "Bryson Brave Nyungu is a multidisciplinary technology entrepreneur, healthcare technology specialist, software developer, and financial markets practitioner with an educational and technical background spanning healthcare sciences, orthotics and prosthetics engineering, software engineering, artificial intelligence, electrical technology, and financial markets.",
    "His academic foundation includes a Higher National Diploma (HND) in Orthopaedics and a Higher National Diploma (HND) in Orthotics and Prosthetics Engineering from the Kenya Medical Training College (KMTC). These qualifications provide a foundation in human anatomy, musculoskeletal rehabilitation, assistive technology, prosthetic and orthotic devices, and patient-centred healthcare solutions.",
    "Driven by an interest in technology and digital innovation, he further pursued Software Engineering training at Moringa School, alongside AI Essentials training to strengthen his understanding of modern software development, artificial intelligence, and technology-driven problem-solving.",
    "His technical development also includes electrical knowledge and practical repair training through NAG Tech Institute, broadening his capabilities in technical troubleshooting, electrical systems, and practical engineering applications.",
    "In financial markets, Bryson has developed an interest and practical background in Forex trading, with a focus on institutional trading methodologies, including Inner Circle Trader (ICT), Smart Money Concepts (SMC), and Malaysian Support and Resistance (MSNR). His areas of study include market structure, liquidity, institutional price action, trading psychology, capital preservation, and risk management.",
    "The combination of these disciplines has shaped his vision of building businesses that connect traditionally separate industries through technology, accessibility, and innovation.",
    "As the founder of BMTech, his ambition is to establish an integrated business ecosystem that brings together digital technology, healthcare services, commerce, professional solutions, and knowledge development under one trusted brand.",
    "His leadership philosophy is centred on practical innovation, continuous learning, integrity, accessibility, and building solutions that address real-world challenges.",
  ],
} as const;

export interface QualificationGroup {
  area: string;
  /** Omitted where the profile names a programme but no institution. */
  institution?: string;
  /** Exactly as stated by the founder; never upgraded to a certificate or degree. */
  credentials: readonly string[];
  foundation: readonly string[];
  note?: string;
}

export const QUALIFICATIONS: readonly QualificationGroup[] = [
  {
    area: "Healthcare & medical engineering",
    institution: "Kenya Medical Training College (KMTC)",
    credentials: [
      "Higher National Diploma (HND) in Orthopaedics",
      "Higher National Diploma (HND) in Orthotics and Prosthetics Engineering",
    ],
    foundation: [
      "Orthopaedic sciences",
      "Human anatomy and musculoskeletal systems",
      "Orthotic and prosthetic technology",
      "Assistive devices and rehabilitation technology",
      "Patient-centred healthcare solutions",
    ],
  },
  {
    area: "Software engineering",
    institution: "Moringa School",
    credentials: ["Software Engineering training"],
    foundation: [
      "Software development principles",
      "Programming and application development",
      "Software engineering practices and problem-solving",
    ],
  },
  {
    area: "Artificial intelligence",
    credentials: ["AI Essentials training"],
    foundation: [
      "Artificial intelligence fundamentals",
      "AI applications and practical use cases",
      "Understanding AI-powered technologies",
      "Exploring intelligent automation and digital innovation",
    ],
  },
  {
    area: "Electrical technology",
    institution: "NAG Tech Institute",
    credentials: ["Electrical knowledge and practical repair training"],
    foundation: [
      "Electrical systems fundamentals",
      "Electrical troubleshooting",
      "Practical electrical repair knowledge",
    ],
  },
  {
    area: "Financial markets & trading education",
    institution: "Independent technical development & practical market experience",
    credentials: [],
    foundation: [
      "Inner Circle Trader (ICT) methodology",
      "Smart Money Concepts (SMC)",
      "Malaysian Support and Resistance (MSNR)",
      "Market structure and liquidity analysis",
      "Institutional price action",
      "Trading psychology and discipline",
      "Risk management and capital preservation",
      "Algorithmic and automated trading concepts",
    ],
    note: "Forex trading methodologies are areas of specialised study and practical market experience, not academic qualifications or professional regulatory licences.",
  },
];

/** Videos supplied by the founder. Titles are not stated, so none are shown. */
export const VIDEOS = [{ youtubeId: "a-lZumNQ61A", format: "short" as const }] as const;
