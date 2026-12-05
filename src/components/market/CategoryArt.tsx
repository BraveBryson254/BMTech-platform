/** Line drawings for root categories, used until an admin uploads a category image. Not product photos. */
const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ART: Record<string, React.ReactNode> = {
  orthotics: (
    <g {...stroke}>
      <path d="M78 22h40v86c0 10 6 16 16 20l26 10c8 3 10 14 0 16H82c-8 0-12-6-12-14V30c0-5 3-8 8-8z" />
      <path d="M70 52h48M70 80h48" />
      <rect x="62" y="44" width="64" height="14" rx="4" />
      <rect x="62" y="72" width="64" height="14" rx="4" />
    </g>
  ),
  prosthetics: (
    <g {...stroke}>
      <path d="M80 18h40l-4 34H84z" />
      <path d="M86 52h28l-2 10H88z" />
      <path d="M100 62v62" strokeWidth="6" />
      <circle cx="100" cy="72" r="6" />
      <path d="M92 124h16l4 12H90z" />
      <path d="M86 136h34c12 0 22 6 24 14H82c-6 0-6-14 4-14z" />
    </g>
  ),
  "mobility-assistive": (
    <g {...stroke}>
      <circle cx="88" cy="120" r="34" />
      <circle cx="88" cy="120" r="4" />
      <circle cx="140" cy="146" r="8" />
      <path d="M70 44v52h58l12 50M70 96h-6M62 44h16M118 96l14-30h18" />
      <circle cx="74" cy="32" r="0" />
    </g>
  ),
  rehabilitation: (
    <g {...stroke}>
      <path d="M30 150h140M44 150V70M156 150V70M36 70h128M36 96h128" />
      <circle cx="100" cy="44" r="10" />
      <path d="M100 54v44M100 66l-22 30M100 66l22 30M100 98l-12 50M100 98l14 50" />
    </g>
  ),
  "medical-equipment": (
    <g {...stroke}>
      <rect x="42" y="34" width="116" height="80" rx="8" />
      <path d="M54 78h20l8-20 12 36 10-26 6 10h34" />
      <path d="M86 114v18M114 114v18M70 132h60" />
      <circle cx="146" cy="48" r="4" />
    </g>
  ),
  general: (
    <g {...stroke}>
      <path d="M40 70l60-30 60 30v62l-60 30-60-30z" />
      <path d="M40 70l60 30 60-30M100 100v62M70 55l60 30" />
    </g>
  ),
};

export function CategoryArt({ slug, className }: { slug: string; className?: string }) {
  return (
    <svg viewBox="0 0 200 180" aria-hidden="true" className={className}>
      {ART[slug] ?? ART.general}
    </svg>
  );
}
