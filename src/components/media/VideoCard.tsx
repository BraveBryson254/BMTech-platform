"use client";

import Link from "next/link";
import { useState } from "react";
import { embedUrl, topicLabel, type VideoOrientation, type VideoPlatform } from "@/lib/video";
import { cn } from "@/lib/cn";

export interface VideoCardProps {
  platform: VideoPlatform;
  externalId: string;
  sourceUrl: string;
  orientation: VideoOrientation;
  title: string;
  summary: string | null;
  topic: string;
  category?: { slug: string; name: string } | null;
}

const PLATFORM = { youtube: "YouTube", tiktok: "TikTok" } as const;

/**
 * Click-to-play video. Nothing loads from YouTube or TikTok until the visitor presses play
 * (no cookies or third-party requests before then); YouTube plays from youtube-nocookie.com.
 */
export function VideoCard({ platform, externalId, sourceUrl, orientation, title, summary, topic, category }: VideoCardProps) {
  const [playing, setPlaying] = useState(false);
  const portrait = orientation === "portrait";
  return (
    <figure className={cn("flex flex-col", !portrait && "sm:col-span-2")}>
      <div className={cn("relative overflow-hidden rounded-[var(--radius-m)] border border-rule bg-[var(--bm-obsidian)]", portrait ? "aspect-[9/16]" : "aspect-video")}>
        {playing ? (
          <iframe src={embedUrl(platform, externalId)} title={title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen className="absolute inset-0 size-full" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`Play: ${title}`}
            className="group absolute inset-0 flex flex-col justify-between p-5 text-left text-[var(--bm-white)] [background:radial-gradient(120%_70%_at_30%_20%,color-mix(in_srgb,var(--bm-violet)_45%,transparent),transparent_60%),radial-gradient(90%_60%_at_80%_90%,color-mix(in_srgb,var(--bm-cyan)_30%,transparent),transparent_70%)]">
            <span className="self-start rounded-full bg-white/10 px-3 py-1 text-[0.75rem] font-semibold ring-1 ring-white/25">{topicLabel(topic)}</span>
            <span className={cn("flex items-center justify-center self-center rounded-full bg-white/10 ring-1 ring-white/30 backdrop-blur transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none", portrait ? "size-16" : "size-12 sm:size-16")}>
              <svg width="20" height="22" viewBox="0 0 20 22" aria-hidden="true"><path d="M2 1.5v19L19 11z" fill="currentColor" /></svg>
            </span>
            <span className="grid gap-1">
              <span className={cn("font-semibold leading-snug", portrait ? "line-clamp-3 text-[1.05rem]" : "line-clamp-2 text-[0.95rem] sm:text-[1.05rem]")}>{title}</span>
              <span className={cn("text-[0.75rem] text-white/70", !portrait && "hidden sm:block")}>Plays from {PLATFORM[platform]} when you press play.</span>
            </span>
          </button>
        )}
      </div>
      <figcaption className="mt-3 grid gap-1.5 text-[length:var(--text-step--1)]">
        {playing && <span className="font-semibold text-ink">{title}</span>}
        {summary && <span className="text-ink-muted">{summary}</span>}
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-ink-muted">
          <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-ink">Watch on {PLATFORM[platform]}</a>
          {category && <Link href={`/c/${category.slug}`} className="underline underline-offset-4 hover:text-ink">Shop {category.name}</Link>}
        </span>
      </figcaption>
    </figure>
  );
}

/** Grid that fits tall (TikTok, Shorts) and wide videos together. */
export function VideoGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] items-start gap-x-5 gap-y-8">{children}</div>;
}

export function LearningNote() {
  return (
    <p className="rounded-[var(--radius-s)] border border-rule bg-surface-raised px-4 py-3 text-[0.9rem] text-ink-muted">
      These videos are for learning. They do not replace assessment, fitting or treatment by a qualified professional.
      In an emergency in Kenya, call <a href="tel:999" className="font-semibold text-ink underline underline-offset-4">999</a> or{" "}
      <a href="tel:112" className="font-semibold text-ink underline underline-offset-4">112</a>.
    </p>
  );
}
