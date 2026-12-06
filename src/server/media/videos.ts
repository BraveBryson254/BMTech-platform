import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, asUser, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { VIDEO_TOPICS, parseVideoUrl, type VideoOrientation, type VideoPlatform } from "@/lib/video";
import { optionalText, parseForm, text } from "@/server/validation";

export interface Video {
  id: string;
  platform: VideoPlatform;
  external_id: string;
  source_url: string;
  orientation: VideoOrientation;
  title: string;
  summary: string | null;
  topic: string;
  category_id: string | null;
  category_slug: string | null;
  category_name: string | null;
  sort: number;
  is_published: boolean;
}

const COLS = `v.id, v.platform, v.external_id, v.source_url, v.orientation, v.title, v.summary, v.topic, v.category_id,
  c.slug category_slug, c.name category_name, v.sort, v.is_published`;
const ORDER = "order by v.sort, v.published_at desc nulls last, v.created_at desc";

/** Published videos, optionally one topic. Counts per topic drive the filter chips. */
export async function publicVideos(topic?: string): Promise<{ videos: Video[]; counts: Record<string, number> }> {
  return asUser(null, async (sql) => ({
    videos: await sql.query<Video>(
      `select ${COLS} from videos v left join categories c on c.id = v.category_id where ($1::text is null or v.topic = $1) ${ORDER} limit 200`,
      [topic ?? null]),
    counts: Object.fromEntries((await sql.query<{ topic: string; n: number }>("select topic, count(*)::int n from videos group by topic")).map((r) => [r.topic, r.n])),
  }));
}

/** Published videos tagged with this category, any category inside it, or any category above it. */
export async function videosForCategory(categoryId: string, limit = 6): Promise<Video[]> {
  return asUser(null, (sql) => sql.query<Video>(
    `with recursive down as (select id from categories where id = $1 union select c.id from categories c join down d on c.parent_id = d.id),
          up as (select id, parent_id from categories where id = $1 union select c.id, c.parent_id from categories c join up u on c.id = u.parent_id)
     select ${COLS} from videos v left join categories c on c.id = v.category_id
      where v.category_id in (select id from down union select id from up) ${ORDER} limit $2`,
    [categoryId, limit]));
}

export async function allVideos(): Promise<Video[]> {
  await requirePermission("content.manage");
  return asService((sql) => sql.query<Video>(`select ${COLS} from videos v left join categories c on c.id = v.category_id order by v.is_published desc, v.sort, v.created_at desc`));
}

const schema = z.object({
  url: z.string().trim().min(1, "Paste the video address.").max(500),
  title: text(3, 120, "Title"),
  summary: optionalText(500),
  topic: z.enum(VIDEO_TOPICS.map((t) => t.value) as [string, ...string[]], { message: "Choose a topic." }),
  categoryId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  orientation: z.enum(["auto", "portrait", "landscape"]).default("auto"),
  sort: z.coerce.number().int().min(0).max(999).default(0),
  publish: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
});

/** Add or edit a video. Returns its id. */
export async function saveVideo(id: string | null, data: FormData): Promise<string> {
  const admin = await requirePermission("content.manage");
  const v = parseForm(schema, data);
  const parsed = parseVideoUrl(v.url);
  if ("error" in parsed) throw new UserError("Please check the highlighted fields.", { url: parsed.error });
  const orientation = v.orientation === "auto" ? parsed.orientation : v.orientation;
  return asService(async (sql) => {
    if (v.categoryId && !(await one(sql, "select 1 from categories where id = $1", [v.categoryId]))) {
      throw new UserError("Please check the highlighted fields.", { categoryId: "Choose a category from the list." });
    }
    const taken = await one<{ id: string }>(sql, "select id from videos where platform = $1 and external_id = $2 and id is distinct from $3", [parsed.platform, parsed.id, id]);
    if (taken) throw new UserError("Please check the highlighted fields.", { url: "This video is already in the library." });
    const params = [parsed.platform, parsed.id, parsed.url, orientation, v.title, v.summary, v.topic, v.categoryId ?? null, v.sort, v.publish, admin.id];
    const row = id
      ? await one<{ id: string }>(sql,
          `update videos set platform = $1, external_id = $2, source_url = $3, orientation = $4, title = $5, summary = $6, topic = $7,
                  category_id = $8, sort = $9, is_published = $10, published_at = case when $10 then coalesce(published_at, now()) else published_at end,
                  updated_at = now()
            where id = $12 returning id`, [...params, id])
      : await one<{ id: string }>(sql,
          `insert into videos (platform, external_id, source_url, orientation, title, summary, topic, category_id, sort, is_published, published_at, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, case when $10 then now() end, $11) returning id`, params);
    if (!row) throw new UserError("Video not found.");
    await audit(sql, { actorId: admin.id, action: id ? "video.update" : "video.create", targetType: "video", targetId: row.id,
      after: { platform: parsed.platform, id: parsed.id, title: v.title, topic: v.topic, published: v.publish } });
    return row.id;
  });
}

export async function setVideoPublished(id: string, publish: boolean): Promise<void> {
  const admin = await requirePermission("content.manage");
  await asService(async (sql) => {
    const row = await one(sql, "update videos set is_published = $2, published_at = case when $2 then coalesce(published_at, now()) else published_at end, updated_at = now() where id = $1 returning id", [id, publish]);
    if (!row) throw new UserError("Video not found.");
    await audit(sql, { actorId: admin.id, action: publish ? "video.publish" : "video.hide", targetType: "video", targetId: id });
  });
}

export async function deleteVideo(id: string): Promise<void> {
  const admin = await requirePermission("content.manage");
  await asService(async (sql) => {
    const row = await one<{ title: string }>(sql, "delete from videos where id = $1 returning title", [id]);
    if (!row) throw new UserError("Video not found.");
    await audit(sql, { actorId: admin.id, action: "video.delete", targetType: "video", targetId: id, before: row });
  });
}
