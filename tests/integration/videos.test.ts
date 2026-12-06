import { beforeAll, describe, expect, it } from "vitest";
import { asService } from "@/server/db";
import { deleteVideo, publicVideos, saveVideo, setVideoPublished, videosForCategory } from "@/server/media/videos";
import { makeUser } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
let adminId: string;
beforeAll(async () => { adminId = (await makeUser({ role: "super_admin" })).id; });

describe("video library", () => {
  it("adds, lists by topic and category, hides and removes", async () => {
    const [parent, child] = await asService(async (sql) => {
      const p = (await sql.query<{ id: string }>("insert into categories (slug, name) values ('vt-parent-' || gen_random_uuid(), 'VT parent') returning id"))[0];
      const c = (await sql.query<{ id: string }>("insert into categories (slug, name, parent_id) values ('vt-child-' || gen_random_uuid(), 'VT child', $1) returning id", [p.id]))[0];
      return [p.id, c.id];
    });
    await actAs(adminId);
    const id = await saveVideo(null, form({ url: "https://www.tiktok.com/@bmtech/video/7301234567890123499", title: "Putting on a knee brace", topic: "device-guide", categoryId: child, publish: "on" }));
    const hidden = await saveVideo(null, form({ url: "https://youtu.be/AAAAAAAAAA1", title: "Draft first aid video", topic: "first-aid" }));

    const all = await publicVideos("device-guide");
    expect(all.videos.map((v) => v.id)).toContain(id);
    expect((await publicVideos()).videos.map((v) => v.id)).not.toContain(hidden);
    expect((await publicVideos("first-aid")).videos.map((v) => v.id)).not.toContain(hidden);
    // Tagged on the child: shows on the child and on the parent above it.
    expect((await videosForCategory(child)).map((v) => v.id)).toEqual([id]);
    expect((await videosForCategory(parent)).map((v) => v.id)).toEqual([id]);

    await expect(saveVideo(null, form({ url: "https://www.tiktok.com/@other/video/7301234567890123499", title: "Same video again", topic: "device-guide" })))
      .rejects.toMatchObject({ fieldErrors: { url: expect.stringMatching(/already/) } });
    await expect(saveVideo(null, form({ url: "https://vm.tiktok.com/abc/", title: "Share link", topic: "device-guide" })))
      .rejects.toMatchObject({ fieldErrors: { url: expect.stringMatching(/share link/) } });

    await setVideoPublished(id, false);
    expect(await videosForCategory(child)).toEqual([]);
    await deleteVideo(id);
    await deleteVideo(hidden);
  });

  it("refuses people without content rights", async () => {
    const user = await makeUser({});
    await actAs(user.id);
    await expect(saveVideo(null, form({ url: "https://youtu.be/AAAAAAAAAA2", title: "Nope", topic: "first-aid" }))).rejects.toThrow();
  });
});
