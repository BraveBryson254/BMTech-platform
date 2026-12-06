import type { Video } from "@/server/media/videos";
import type { VideoCardProps } from "./VideoCard";

export const videoProps = (v: Video): VideoCardProps & { key: string } => ({
  key: v.id, platform: v.platform, externalId: v.external_id, sourceUrl: v.source_url, orientation: v.orientation,
  title: v.title, summary: v.summary, topic: v.topic,
  category: v.category_slug && v.category_name ? { slug: v.category_slug, name: v.category_name } : null,
});
