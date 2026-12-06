import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DivisionShell } from "@/components/divisions/DivisionShell";
import { LearningNote, VideoCard, VideoGrid } from "@/components/media/VideoCard";
import { videoProps } from "@/components/media/videoProps";
import { getDivision } from "@/lib/divisions";
import { VIDEO_TOPICS, topicLabel } from "@/lib/video";
import { publicVideos } from "@/server/media/videos";
import { cn } from "@/lib/cn";

const division = getDivision("knowledge");

export const metadata: Metadata = {
  title: division.fullName,
  description: `${division.tagline} ${division.summary}`,
};

type Props = { searchParams: Promise<{ topic?: string | string[] }> };

async function Library({ searchParams }: Props) {
  const raw = (await searchParams).topic;
  const topic = VIDEO_TOPICS.some((t) => t.value === raw) ? (raw as string) : undefined;
  const { videos, counts } = await publicVideos(topic);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const chip = (active: boolean) =>
    cn("inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[0.9rem] font-medium",
      active ? "border-accent bg-accent text-accent-ink" : "border-rule hover:border-accent");

  return (
    <>
      <nav aria-label="Video topics" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <Link href="/knowledge#videos" scroll={false} className={chip(!topic)} aria-current={!topic ? "page" : undefined}>All <span className="opacity-70">{total}</span></Link>
        {VIDEO_TOPICS.filter((t) => counts[t.value]).map((t) => (
          <Link key={t.value} href={`/knowledge?topic=${t.value}#videos`} scroll={false} className={chip(topic === t.value)} aria-current={topic === t.value ? "page" : undefined}>
            {t.label} <span className="opacity-70">{counts[t.value]}</span>
          </Link>
        ))}
      </nav>
      {videos.length === 0 ? (
        <p className="text-ink-muted">{topic ? `No ${topicLabel(topic).toLowerCase()} videos yet.` : "No videos yet."}</p>
      ) : (
        <VideoGrid>{videos.map((v) => { const { key, ...p } = videoProps(v); return <VideoCard key={key} {...p} />; })}</VideoGrid>
      )}
    </>
  );
}

export default function KnowledgePage(props: Props) {
  return (
    <DivisionShell slug="knowledge">
      <section id="videos" aria-labelledby="videos-title" className="grid scroll-mt-24 gap-6">
        <div className="max-w-[40rem]">
          <h2 id="videos-title" className="font-display text-[length:var(--text-step-2)] font-semibold tracking-[-0.01em]">Videos</h2>
          <p className="mt-3 text-ink-muted">
            Short lessons from BMTech on choosing and using devices, first aid, rehabilitation and care at home. Each one opens a
            player here; nothing loads from YouTube or TikTok until you press play.
          </p>
        </div>
        <LearningNote />
        <Suspense fallback={<p className="text-ink-muted">Loading videos…</p>}>
          <Library {...props} />
        </Suspense>
      </section>
    </DivisionShell>
  );
}
