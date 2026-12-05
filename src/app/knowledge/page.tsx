import type { Metadata } from "next";
import { DivisionShell } from "@/components/divisions/DivisionShell";
import { YouTubeShort } from "@/components/media/YouTubeShort";
import { VIDEOS } from "@/content/company";
import { getDivision } from "@/lib/divisions";

const division = getDivision("knowledge");

export const metadata: Metadata = {
  title: division.fullName,
  description: `${division.tagline} ${division.summary}`,
};

export default function KnowledgePage() {
  return (
    <DivisionShell slug="knowledge">
      <section aria-labelledby="videos-title" className="grid gap-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
        <div className="max-w-[34rem]">
          <h2 id="videos-title" className="font-display text-[length:var(--text-step-2)] font-semibold tracking-[-0.01em]">
            Videos
          </h2>
          <p className="mt-4 text-ink-muted">
            Short videos from BMTech. Articles, tutorials and longer lessons are added to the Knowledge Hub as they are
            published.
          </p>
        </div>
        <div className="flex flex-wrap gap-6">
          {VIDEOS.map((v) => (
            <YouTubeShort key={v.youtubeId} id={v.youtubeId} label="BMTech video on YouTube" />
          ))}
        </div>
      </section>
    </DivisionShell>
  );
}
