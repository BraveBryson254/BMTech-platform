import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { VIDEO_TOPICS, topicLabel } from "@/lib/video";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { allVideos, type Video } from "@/server/media/videos";
import { videoAction, videoDeleteAction, videoPublishAction } from "../actions";

export const metadata: Metadata = { title: "Videos · Admin", robots: { index: false } };

type Option = { value: string; label: string };

async function Videos() {
  await requireAdminPage("/admin/videos", "content.manage");
  const [videos, categories] = await Promise.all([
    allVideos(),
    asService((sql) => sql.query<{ id: string; label: string }>(
      `with recursive t as (
         select id, name, sort, 0 depth, array[sort::text || name] path from categories where parent_id is null
         union all select c.id, c.name, c.sort, t.depth + 1, t.path || (c.sort::text || c.name) from categories c join t on c.parent_id = t.id)
       select id, repeat('— ', depth) || name label from t order by path`)),
  ]);
  const categoryOptions = categories.map((c) => ({ value: c.id, label: c.label }));
  const published = videos.filter((v) => v.is_published).length;

  return (
    <div className="grid gap-10">
      <p className="max-w-3xl text-[0.95rem] text-ink-muted">
        Paste a YouTube or TikTok address. Published videos appear on the <a href="/knowledge#videos" className="underline underline-offset-4">Knowledge Hub</a>, filtered by topic, and on the page of the category you link them to (and the pages above and below it).
        {" "}{published} of {videos.length} published.
      </p>

      <section>
        <h2 className="mb-3 font-semibold">Add a video</h2>
        <Card><ActionForm action={videoAction} submit="Add video" className="max-w-3xl"><VideoFields categories={categoryOptions} /></ActionForm></Card>
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Library</h2>
        <div className="grid gap-3">
          {videos.length === 0 && <Card><p className="text-ink-muted">No videos yet.</p></Card>}
          {videos.map((v) => (
            <details key={v.id} className="rounded-[var(--radius-s)] border border-rule bg-surface-raised px-4 py-3">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{v.title}</span>
                <span className="text-[0.85rem] text-ink-muted">{v.platform === "youtube" ? "YouTube" : "TikTok"} · {topicLabel(v.topic)}{v.category_name ? ` · ${v.category_name}` : ""}</span>
                <Status value={v.is_published ? "published" : "hidden"} />
              </summary>
              <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_200px]">
                <ActionForm action={videoAction} submit="Save video"><VideoFields v={v} categories={categoryOptions} /></ActionForm>
                <div className="grid content-start gap-3">
                  <ActionForm action={videoPublishAction} submit={v.is_published ? "Hide from site" : "Publish"} submitVariant="secondary">
                    <input type="hidden" name="videoId" value={v.id} /><input type="hidden" name="publish" value={v.is_published ? "0" : "1"} />
                  </ActionForm>
                  <ActionForm action={videoDeleteAction} submit="Remove from library" submitVariant="secondary">
                    <input type="hidden" name="videoId" value={v.id} />
                    <p className="text-[0.8rem] text-ink-muted">Removes it from BMTech only. The video stays on {v.platform === "youtube" ? "YouTube" : "TikTok"}.</p>
                  </ActionForm>
                  <a href={v.source_url} target="_blank" rel="noopener noreferrer" className="text-[0.9rem] underline underline-offset-4">Open original</a>
                </div>
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function VideoFields({ v, categories }: { v?: Video; categories: Option[] }) {
  return (
    <>
      {v && <input type="hidden" name="videoId" value={v.id} />}
      <Input label="Video address" name="url" defaultValue={v?.source_url} required placeholder="https://www.youtube.com/watch?v=… or https://www.tiktok.com/@you/video/…"
        hint="YouTube (videos and Shorts) or TikTok. For TikTok, open the video in a browser and copy the full address; share links like vm.tiktok.com don't work." />
      <Input label="Title" name="title" defaultValue={v?.title} required maxLength={120} />
      <TextArea label="Short description" name="summary" defaultValue={v?.summary ?? ""} optional rows={2} maxLength={500} hint="One or two sentences on what the viewer will learn." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Topic" name="topic" defaultValue={v?.topic ?? "device-guide"} options={VIDEO_TOPICS.map((t) => ({ value: t.value, label: t.label }))} />
        <Select label="Show on category page" name="categoryId" defaultValue={v?.category_id ?? ""} optional placeholder="None" options={categories} />
        <Select label="Shape" name="orientation" defaultValue={v ? v.orientation : "auto"}
          options={[{ value: "auto", label: "From the link" }, { value: "portrait", label: "Tall (TikTok, Shorts)" }, { value: "landscape", label: "Wide" }]} />
        <Input label="Order" name="sort" inputMode="numeric" defaultValue={String(v?.sort ?? 0)} hint="Lower numbers show first." />
      </div>
      <Checkbox label="Publish on the site" name="publish" defaultChecked={v ? v.is_published : true} />
    </>
  );
}

export default function VideosPage() {
  return <><PageTitle>Videos</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Videos /></Suspense></>;
}
