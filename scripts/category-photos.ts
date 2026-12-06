/**
 * Upload category photos from a folder, from the command line.
 *   npm run categories:photos -- --dir <folder> --email <admin email>
 * The folder holds the images and a photos.json: [{ "slug": "orthotics", "file": "orthotics.jpg", "credit": "Photo: …" }].
 * Needs DATABASE_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (the photos go to the live storage bucket).
 * Each photo goes through the same checks and resizing as an upload in Admin → Catalogue.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { audit } from "@/server/audit";
import { asService, one } from "@/server/db";
import { storeImage } from "@/server/storage";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const dir = flag("dir");
const email = flag("email");
if (!dir || !email) {
  console.error("Usage: npm run categories:photos -- --dir <folder> --email <admin email>");
  process.exit(1);
}
for (const key of ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
  if (!process.env[key]) {
    console.error(`Set ${key} first. Without the Supabase settings the photos would be saved on this computer, not on the website.`);
    process.exit(1);
  }
}

const list = JSON.parse(readFileSync(join(dir, "photos.json"), "utf8").replace(/^\uFEFF/, "")) as { slug: string; file: string; credit?: string }[];
let ok = 0;
await asService(async (sql) => {
  const admin = await one<{ id: string }>(
    sql,
    `select u.id from users u where lower(u.email) = lower($1) and u.status = 'active'
       and exists (select 1 from admin_roles ar join role_permissions rp on rp.role_code = ar.role_code
                    where ar.user_id = u.id and rp.permission_code = 'catalogue.manage')`,
    [email],
  );
  if (!admin) throw new Error(`${email} is not an admin with permission to manage the catalogue.`);
  for (const item of list) {
    const cat = await one<{ id: string }>(sql, "select id from categories where slug = $1", [item.slug]);
    if (!cat) { console.log(`Skipped ${item.slug}: no category with that slug.`); continue; }
    const buf = readFileSync(join(dir, item.file));
    const fileId = await storeImage(sql, new File([buf], item.file, { type: "image/jpeg" }), { ownerId: admin.id, purpose: "category", shape: "landscape" });
    await sql.query("update categories set image_file_id = $2, image_credit = $3 where id = $1", [cat.id, fileId, item.credit?.trim() || null]);
    await audit(sql, { actorId: admin.id, action: "category.updated", targetType: "category", targetId: cat.id, after: { image: item.file, credit: item.credit } });
    console.log(`Uploaded ${item.slug}`);
    ok++;
  }
});
console.log(`Done: ${ok} of ${list.length} photos uploaded.`);
process.exit(0);
