/** Topics for educational videos. The order here is the order of the filters on the Knowledge Hub. */
export const VIDEO_TOPICS = [
  { value: "device-guide", label: "Device guides" },
  { value: "first-aid", label: "First aid" },
  { value: "rehabilitation", label: "Rehabilitation" },
  { value: "care-at-home", label: "Care at home" },
  { value: "about-bmtech", label: "About BMTech" },
] as const;
export type VideoTopic = (typeof VIDEO_TOPICS)[number]["value"];
export const topicLabel = (t: string) => VIDEO_TOPICS.find((x) => x.value === t)?.label ?? t;

export type VideoPlatform = "youtube" | "tiktok";
export type VideoOrientation = "portrait" | "landscape";
export interface ParsedVideo { platform: VideoPlatform; id: string; orientation: VideoOrientation; url: string }

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const TT_ID = /^\d{15,25}$/;

/**
 * Read a YouTube or TikTok address as pasted from the app or browser. Returns an error message for anything else.
 * TikTok share links (vm.tiktok.com, /t/…) hide the video number, so the full address is needed.
 */
export function parseVideoUrl(input: string): ParsedVideo | { error: string } {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return { error: "Paste the full video address." };
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const yt = (id: string | null | undefined, orientation: VideoOrientation): ParsedVideo | { error: string } =>
    id && YT_ID.test(id)
      ? { platform: "youtube", id, orientation, url: orientation === "portrait" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}` }
      : { error: "That YouTube address has no video in it." };

  if (host === "youtu.be") return yt(parts[0], "landscape");
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "shorts") return yt(parts[1], "portrait");
    if (parts[0] === "watch") return yt(u.searchParams.get("v"), "landscape");
    if (parts[0] === "embed" || parts[0] === "live") return yt(parts[1], "landscape");
    return { error: "Use the address of one video, not a channel or playlist." };
  }
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com" || (host === "tiktok.com" && parts[0] === "t")) {
    return { error: "That is a TikTok share link. Open it in a browser and copy the full address (it contains /video/ and a long number)." };
  }
  if (host === "tiktok.com") {
    const i = parts.indexOf("video");
    const id = i >= 0 ? parts[i + 1] : undefined;
    if (id && TT_ID.test(id)) return { platform: "tiktok", id, orientation: "portrait", url: `https://www.tiktok.com/${parts.slice(0, i + 2).join("/")}` };
    return { error: "That TikTok address has no video number in it." };
  }
  return { error: "Only YouTube and TikTok videos can be added." };
}

export function embedUrl(platform: VideoPlatform, id: string): string {
  return platform === "youtube"
    ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`
    : `https://www.tiktok.com/player/v1/${id}?autoplay=1&rel=0&description=1`;
}
