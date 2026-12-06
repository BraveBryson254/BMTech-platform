/**
 * Hero backdrop: outlined geometry whose gradient strokes drift through the brand hues
 * (violet, cobalt, cyan, champagne). Pure SVG + CSS, no script. Static under reduced motion.
 */
const STOPS = ["geo-stop-a", "geo-stop-b", "geo-stop-c"] as const;

export function HeroGeometry() {
  return (
    <svg aria-hidden="true" viewBox="0 0 600 600" className="geo-field pointer-events-none [mask-image:linear-gradient(to_bottom,#000_38%,transparent_60%)] absolute -right-40 -top-24 -z-10 h-[620px] w-[620px] opacity-45 lg:opacity-70 sm:-right-24 lg:right-0 lg:top-[-60px] lg:h-[720px] lg:w-[720px]">
      <defs>
        <linearGradient id="geo-ink" x1="0" y1="0" x2="1" y2="1">
          {STOPS.map((c, i) => (
            <stop key={c} offset={`${i * 50}%`} className={c} />
          ))}
        </linearGradient>
        <radialGradient id="geo-glow">
          <stop offset="0%" className="geo-stop-b" stopOpacity="0.35" />
          <stop offset="100%" className="geo-stop-a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="330" cy="290" r="250" fill="url(#geo-glow)" />
      <g fill="none" stroke="url(#geo-ink)" strokeLinejoin="round">
        <g className="geo-spin-slow" strokeWidth="2.5">
          <polygon points="330,70 520,180 520,400 330,510 140,400 140,180" />
          <polygon points="330,150 450,220 450,360 330,430 210,360 210,220" strokeOpacity="0.6" />
        </g>
        <g className="geo-spin-rev" strokeWidth="2">
          <polygon points="330,200 425,365 235,365" />
          <rect x="268" y="228" width="124" height="124" transform="rotate(45 330 290)" strokeOpacity="0.55" />
        </g>
        <circle cx="330" cy="290" r="236" strokeWidth="1.5" strokeDasharray="2 10" strokeLinecap="round" className="geo-spin-slow" />
        <circle cx="520" cy="180" r="9" strokeWidth="2.5" />
        <circle cx="140" cy="400" r="6" strokeWidth="2.5" />
      </g>
    </svg>
  );
}
