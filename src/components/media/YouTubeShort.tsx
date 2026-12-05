"use client";

import { useState } from "react";

/**
 * Click-to-play YouTube embed. Nothing loads from YouTube until the visitor presses play
 * (no cookies or third-party requests before consent); playback uses youtube-nocookie.com.
 */
export function YouTubeShort({ id, label }: { id: string; label: string }) {
  const [playing, setPlaying] = useState(false);
  const watchUrl = `https://www.youtube.com/shorts/${id}`;

  return (
    <figure className="w-[300px] max-w-full shrink-0">
      <div className="relative aspect-[9/16] overflow-hidden rounded-[var(--radius-m)] border border-rule bg-[var(--bm-obsidian)]">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`}
            title={label}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 size-full"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="group absolute inset-0 flex flex-col items-center justify-center gap-4 text-[var(--bm-white)] [background:radial-gradient(120%_70%_at_30%_20%,color-mix(in_srgb,var(--bm-violet)_45%,transparent),transparent_60%),radial-gradient(90%_60%_at_80%_90%,color-mix(in_srgb,var(--bm-cyan)_30%,transparent),transparent_70%)]"
          >
            <span className="flex size-16 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/30 backdrop-blur transition-transform duration-300 group-hover:scale-105">
              <svg width="20" height="22" viewBox="0 0 20 22" aria-hidden="true">
                <path d="M2 1.5v19L19 11z" fill="currentColor" />
              </svg>
            </span>
            <span className="font-semibold">Play video</span>
            <span className="max-w-[16rem] text-center text-[0.8rem] text-white/70">
              Loads from YouTube when you press play.
            </span>
          </button>
        )}
      </div>
      <figcaption className="mt-3 text-[length:var(--text-step--1)] text-ink-muted">
        <a href={watchUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-ink">
          Watch on YouTube
        </a>
      </figcaption>
    </figure>
  );
}
