import Link from "next/link";
import { cn } from "@/lib/cn";

/** Lockup aspect ratio (width / height) of public/brand/bmtech-lockup-*.webp. */
const RATIO = 3.6;

/** BMTech lockup (mark + wordmark) cropped from the supplied logo; designed for dark surfaces. */
export function Logo({ height = 44, className }: { height?: number; className?: string }) {
  return (
    <Link href="/" aria-label="BMTech home" className={cn("inline-flex shrink-0", className)}>
      <img
        src="/brand/bmtech-lockup-96.webp"
        srcSet="/brand/bmtech-lockup-48.webp 1x, /brand/bmtech-lockup-96.webp 2x, /brand/bmtech-lockup-144.webp 3x"
        width={Math.round(height * RATIO)}
        height={height}
        alt=""
        decoding="async"
        className="block h-auto"
        style={{ width: Math.round(height * RATIO) }}
      />
    </Link>
  );
}
