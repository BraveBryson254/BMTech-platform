/**
 * Import products from a CSV into a vendor's catalogue, from the command line.
 *   npm run import:products -- --file Products.csv --email you@example.com [--dry-run]
 * Uses DATABASE_URL. Rows are validated exactly as on the website's import page and saved as drafts.
 * The email must belong to the owner or a staff member of an approved vendor.
 */
import { readFileSync } from "node:fs";
import { asService } from "@/server/db";
import { viewerById } from "@/server/auth/session";
import { importProducts, parseCsv } from "@/server/vendors/import";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const file = flag("file");
const email = flag("email");
if (!file || !email) {
  console.error("Usage: npm run import:products -- --file <Products.csv> --email <vendor account email> [--dry-run]");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL first.");
  process.exit(1);
}

const csv = readFileSync(file, "utf8");
const user = await asService((sql) =>
  sql.query<{ id: string }>("select id from users where lower(email) = lower($1)", [email]));
if (!user[0]) throw new Error(`No account with the email ${email}.`);
const viewer = await viewerById(user[0].id);
if (!viewer || viewer.vendorIds.length === 0) throw new Error(`${email} is not linked to a vendor account. Apply at /sell and approve it in Admin first.`);
const vendorId = viewer.vendorIds[0]!;

if (process.argv.includes("--dry-run")) {
  const [header, ...rows] = parseCsv(csv);
  console.log(`Columns: ${header?.length ?? 0}. Products: ${rows.length}. Vendor: ${vendorId}. Nothing saved.`);
  process.exit(0);
}

const report = await importProducts(viewer, vendorId, csv);
for (const f of report.failed) console.log(`Row ${f.row} (${f.name}): ${f.error}`);
console.log(`Created ${report.created.length} draft products. Failed ${report.failed.length}.`);
process.exit(0);
