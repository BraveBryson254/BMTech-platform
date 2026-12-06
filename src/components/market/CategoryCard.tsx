import Link from "next/link";
import { imageUrl } from "@/lib/format";
import { CategoryArt } from "./CategoryArt";

/** A category as a clickable card: its photo when it has one, otherwise the line drawing for its department. */
export function CategoryCard({ slug, name, fileId, artSlug, note }: { slug: string; name: string; fileId: string | null; artSlug: string; note?: string }) {
  return (
    <Link href={`/c/${slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-m)] border border-rule bg-surface-raised transition-colors hover:border-accent focus-visible:outline-offset-4">
      <span className="geo-tile relative grid aspect-[16/10] place-items-center overflow-hidden">
        {fileId ? (
          <img src={imageUrl(fileId, 640)!} alt="" loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transition-none" />
        ) : (
          <CategoryArt slug={artSlug} className="h-[70%] w-auto transition-transform duration-500 group-hover:-translate-y-1 motion-reduce:transition-none" />
        )}
      </span>
      <span className="grid gap-0.5 px-4 py-3">
        <span className="text-[0.98rem] font-semibold leading-snug">{name}</span>
        {note && <span className="text-[0.8rem] text-ink-muted">{note}</span>}
      </span>
    </Link>
  );
}
