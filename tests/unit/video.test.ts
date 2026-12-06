import { describe, expect, it } from "vitest";
import { parseVideoUrl } from "@/lib/video";

describe("parseVideoUrl", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s", "youtube", "dQw4w9WgXcQ", "landscape"],
    ["youtu.be/dQw4w9WgXcQ?si=abc", "youtube", "dQw4w9WgXcQ", "landscape"],
    ["https://youtube.com/shorts/a-lZumNQ61A?feature=share", "youtube", "a-lZumNQ61A", "portrait"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ", "landscape"],
    ["https://www.tiktok.com/@bmtech/video/7301234567890123456?lang=en", "tiktok", "7301234567890123456", "portrait"],
  ])("reads %s", (url, platform, id, orientation) => {
    expect(parseVideoUrl(url)).toMatchObject({ platform, id, orientation });
  });

  it("keeps a clean canonical address", () => {
    expect(parseVideoUrl("https://www.tiktok.com/@bmtech/video/7301234567890123456?is_from_webapp=1")).toMatchObject({ url: "https://www.tiktok.com/@bmtech/video/7301234567890123456" });
    expect(parseVideoUrl("youtu.be/dQw4w9WgXcQ?si=x")).toMatchObject({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  });

  it.each([
    ["https://vm.tiktok.com/ZMabc123/", /share link/],
    ["https://www.youtube.com/@bmtech", /one video/],
    ["https://www.youtube.com/watch?v=short", /no video/],
    ["https://vimeo.com/123456", /Only YouTube and TikTok/],
    ["javascript:alert(1)", /./],
  ])("rejects %s", (url, msg) => {
    const r = parseVideoUrl(url);
    expect("error" in r && r.error).toMatch(msg);
  });
});
