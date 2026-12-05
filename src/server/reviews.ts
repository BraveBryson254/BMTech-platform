import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, asUser, one } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { adminsWith, notify, providerMembers, vendorMembers } from "@/server/notifications/notify";
import { rateLimit } from "@/server/rate-limit";
import { getSetting } from "@/server/settings";
import { optionalText, parseForm } from "@/server/validation";

/**
 * Reviews come only from real, finished purchases: a completed booking (service review) or a delivered order line
 * (product review). One per booking or line. Averages count published reviews only (database trigger).
 */
const reviewSchema = z.object({
  rating: z.coerce.number().int("Choose 1 to 5 stars.").min(1, "Choose 1 to 5 stars.").max(5, "Choose 1 to 5 stars."),
  body: optionalText(2000),
});

// Contact details and links in reviews are a common abuse route (touting, doxxing); refuse them outright.
const CONTACT = /(https?:\/\/|www\.|@[a-z0-9-]+\.[a-z]{2,}|(?:\+?254|0)[17]\d{8})/i;

function checkBody(body: string | null | undefined) {
  if (body && CONTACT.test(body.replace(/\s+/g, ""))) throw new UserError("Please leave out links, emails and phone numbers.", { body: "No contact details." });
}

export async function reviewBooking(viewer: Viewer, bookingId: string, data: FormData): Promise<string> {
  await rateLimit(`review:${viewer.id}`, 10, 86400);
  const input = parseForm(reviewSchema, data);
  checkBody(input.body);
  return asService(async (sql) => {
    const window = await getSetting(sql, "reviews.window_days");
    const mode = await getSetting(sql, "reviews.moderation");
    const b = await one<{ service_id: string; provider_id: string; status: string; ended: Date; number: string }>(
      sql, "select service_id, provider_id, status, upper(slot) ended, number from commerce.bookings where id = $1 and customer_id = $2 for update", [bookingId, viewer.id]);
    if (!b) throw new UserError("Booking not found.");
    if (b.status !== "completed") throw new UserError("You can review a service once the provider has marked it completed.");
    if (Date.now() - b.ended.getTime() > window * 864e5) throw new UserError(`Reviews close ${window} days after the appointment.`);
    const status = mode === "pre" ? "pending" : "published";
    let id: string;
    try {
      id = (await one<{ id: string }>(sql,
        `insert into reviews (kind, service_id, provider_id, booking_id, author_id, rating, body, status)
         values ('service', $1, $2, $3, $4, $5, $6, $7) returning id`,
        [b.service_id, b.provider_id, bookingId, viewer.id, input.rating, input.body ?? null, status]))!.id;
    } catch (err) {
      if (pgCode(err) === PG.uniqueViolation) throw new UserError("You've already reviewed this booking.");
      throw err;
    }
    if (status === "published") {
      await notify(sql, await providerMembers(sql, b.provider_id), { template: "review.new", title: `New ${input.rating}-star review`, body: `A customer reviewed booking ${b.number}.`, link: "/provider/reviews" });
    } else {
      await notify(sql, await adminsWith(sql, "reviews.moderate"), { template: "review.pending", title: "Review waiting for moderation", body: `Booking ${b.number}`, link: "/admin/reviews" });
    }
    return id;
  });
}

export async function reviewOrderItem(viewer: Viewer, orderItemId: string, data: FormData): Promise<string> {
  await rateLimit(`review:${viewer.id}`, 10, 86400);
  const input = parseForm(reviewSchema, data);
  checkBody(input.body);
  return asService(async (sql) => {
    const window = await getSetting(sql, "reviews.window_days");
    const mode = await getSetting(sql, "reviews.moderation");
    const i = await one<{ product_id: string; vendor_id: string; status: string; delivered_at: Date | null }>(
      sql,
      `select i.product_id, vo.vendor_id, vo.fulfilment_status status, vo.delivered_at from commerce.order_items i
         join commerce.vendor_orders vo on vo.id = i.vendor_order_id join commerce.orders o on o.id = i.order_id
        where i.id = $1 and o.customer_id = $2`, [orderItemId, viewer.id]);
    if (!i) throw new UserError("Order item not found.");
    if (i.status !== "delivered" || !i.delivered_at) throw new UserError("You can review an item once it has been delivered.");
    if (Date.now() - i.delivered_at.getTime() > window * 864e5) throw new UserError(`Reviews close ${window} days after delivery.`);
    try {
      const id = (await one<{ id: string }>(sql,
        "insert into reviews (kind, product_id, order_item_id, author_id, rating, body, status) values ('product', $1, $2, $3, $4, $5, $6) returning id",
        [i.product_id, orderItemId, viewer.id, input.rating, input.body ?? null, mode === "pre" ? "pending" : "published"]))!.id;
      await notify(sql, await vendorMembers(sql, i.vendor_id), { template: "review.new", title: `New ${input.rating}-star product review`, body: "A customer reviewed an item they bought.", link: "/vendor" });
      return id;
    } catch (err) {
      if (pgCode(err) === PG.uniqueViolation) throw new UserError("You've already reviewed this item.");
      throw err;
    }
  });
}

const REASONS = ["abusive", "false", "private_information", "spam", "other"] as const;
const AUTO_HIDE_REPORTS = 3;

/** Anyone signed in can report a review once. Several reports hide it until a moderator decides. */
export async function reportReview(viewer: Viewer, reviewId: string, reason: string, detail: string | null): Promise<void> {
  if (!(REASONS as readonly string[]).includes(reason)) throw new UserError("Choose a reason.", { reason: "Required." });
  await rateLimit(`review-report:${viewer.id}`, 20, 86400);
  await asService(async (sql) => {
    const r = await one<{ author_id: string; status: string }>(sql, "select author_id, status from reviews where id = $1 for update", [reviewId]);
    if (!r || r.status === "removed") throw new UserError("Review not found.");
    if (r.author_id === viewer.id) throw new UserError("You can't report your own review.");
    try {
      await sql.query("insert into review_reports (review_id, reporter_id, reason, detail) values ($1, $2, $3, $4)", [reviewId, viewer.id, reason, detail?.slice(0, 1000) || null]);
    } catch (err) {
      if (pgCode(err) === PG.uniqueViolation) throw new UserError("You've already reported this review.");
      throw err;
    }
    const open = (await one<{ n: number }>(sql, "select count(*)::int n from review_reports where review_id = $1 and status = 'open'", [reviewId]))!.n;
    if (open >= AUTO_HIDE_REPORTS && r.status === "published") {
      await sql.query("update reviews set status = 'hidden', moderation_note = 'Hidden automatically after several reports; awaiting a moderator' where id = $1", [reviewId]);
    }
    if (open === 1 || open === AUTO_HIDE_REPORTS) {
      await notify(sql, await adminsWith(sql, "reviews.moderate"), { template: "review.reported", title: "A review was reported", body: `${open} open report${open > 1 ? "s" : ""}.`, link: "/admin/reviews", dedupeKey: `review-report:${reviewId}:${open}` });
    }
  });
}

/** Moderators publish, hide or remove a review. Open reports are closed with the decision. */
export async function moderateReview(reviewId: string, action: "publish" | "hide" | "remove", note: string | null): Promise<void> {
  const admin = await requirePermission("reviews.moderate");
  if (action !== "publish" && !note?.trim()) throw new UserError("Give a reason.", { note: "Required to hide or remove." });
  await asService(async (sql) => {
    const to = { publish: "published", hide: "hidden", remove: "removed" }[action];
    const r = await one<{ author_id: string }>(sql,
      "update reviews set status = $2, moderated_by = $3, moderated_at = now(), moderation_note = $4 where id = $1 and status <> 'removed' returning author_id", [reviewId, to, admin.id, note?.trim() || null]);
    if (!r) throw new UserError("Review not found or already removed.");
    await sql.query("update review_reports set status = $2, decided_by = $3, decided_at = now() where review_id = $1 and status = 'open'",
      [reviewId, action === "publish" ? "dismissed" : "upheld", admin.id]);
    if (action !== "publish") await notify(sql, r.author_id, { template: "review.moderated", title: "Your review was taken down", body: note!.trim(), link: "/account" });
    await audit(sql, { actorId: admin.id, action: `review.${action}`, targetType: "review", targetId: reviewId, reason: note });
  });
}

export interface PublicReview { id: string; rating: number; body: string | null; created_at: Date; service: string | null }

/** Published service reviews for a provider profile, if profiles show reviews. Author identities are never exposed. */
export async function providerReviews(providerId: string, limit = 20): Promise<{ shown: boolean; avg: number | null; count: number; reviews: PublicReview[] }> {
  const shown = await asService((sql) => getSetting(sql, "reviews.show_on_profiles"));
  if (!shown) return { shown, avg: null, count: 0, reviews: [] };
  return asUser(null, async (sql) => {
    const head = await one<{ rating_avg: string | null; rating_count: number }>(sql, "select rating_avg, rating_count from providers where id = $1", [providerId]);
    const reviews = await sql.query<PublicReview>(
      `select r.id, r.rating, r.body, r.created_at, s.name service from reviews r left join services s on s.id = r.service_id
        where r.provider_id = $1 order by r.created_at desc limit ${Math.min(50, limit)}`, [providerId]);
    return { shown, avg: head?.rating_avg ? Number(head.rating_avg) : null, count: head?.rating_count ?? 0, reviews };
  });
}
