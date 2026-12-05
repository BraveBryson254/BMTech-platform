import "server-only";
import { asService, one } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import "./handlers";
import { applyResult } from "./intents";
import { paymentProvider } from "./provider";

import { eventHandlers as extra } from "./events";
export { onProviderEvent } from "./events";

/**
 * Verify, de-duplicate and process one webhook. Charge outcomes are re-verified with the provider's
 * API before anything changes, so a forged or replayed body can't mark something paid.
 */
export async function handleWebhook(rawBody: string, headers: Headers): Promise<{ status: number; outcome: string }> {
  const provider = paymentProvider();
  if (!provider.verifySignature(rawBody, headers)) {
    console.warn("payment webhook with invalid signature rejected");
    return { status: 401, outcome: "bad_signature" };
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { status: 400, outcome: "bad_json" };
  }
  const event = provider.parseWebhook(body);
  let eventId: number;
  try {
    const row = await asService((sql) =>
      one<{ id: number }>(sql, "insert into commerce.payment_events (provider, event_key, event_type, payload, signature_valid) values ($1, $2, $3, $4, true) returning id",
        [provider.name, event.eventKey, event.type, rawBody]),
    );
    eventId = row!.id;
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) return { status: 200, outcome: "duplicate" };
    throw err;
  }
  let outcome = "ignored";
  try {
    if ((event.type === "charge.success" || event.type === "charge.failed") && event.reference) {
      const result = await provider.verify(event.reference);
      const r = await applyResult(event.reference, result, "webhook");
      outcome = r.applied ? `applied:${r.status}` : `noop:${r.status}`;
    } else if (extra.has(event.type) && event.reference) {
      outcome = await extra.get(event.type)!(event.reference, event.data);
    }
  } catch (err) {
    console.error("webhook processing failed", event.eventKey, err);
    // Let the provider retry: drop the dedupe row so the retry is processed.
    await asService((sql) => sql.query("delete from commerce.payment_events where id = $1", [eventId]));
    return { status: 500, outcome: "error" };
  }
  await asService((sql) => sql.query("update commerce.payment_events set processed_at = now(), outcome = $2 where id = $1", [eventId, outcome]));
  return { status: 200, outcome };
}
