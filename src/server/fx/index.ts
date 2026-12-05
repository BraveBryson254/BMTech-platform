import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { getSetting } from "@/server/settings";
import { parseForm, text } from "@/server/validation";
import { fxProvider } from "./providers";

export interface EffectiveRate { rate: number; source: string; at: Date; stale: boolean }

/**
 * The rate to use now for base→quote:
 * 1. an active manual override (finance-set; always wins),
 * 2. else the newest automatic rate, if younger than fx.max_age_hours,
 * 3. else, per fx.fallback, the newest rate ever recorded ("last_known", flagged stale) or nothing ("block").
 */
export async function effectiveRate(sql: Sql, base: string, quote: string): Promise<EffectiveRate | null> {
  if (base === quote) return { rate: 1, source: "identity", at: new Date(0), stale: false };
  const manual = await one<{ rate: string; set_at: Date }>(sql, "select rate, set_at from fx_rates where base = $1 and quote = $2 and is_active", [base, quote]);
  if (manual) return { rate: Number(manual.rate), source: "manual", at: manual.set_at, stale: false };
  const maxAge = await getSetting(sql, "fx.max_age_hours");
  const newest = (onlyApi: boolean) => one<{ rate: string; source: string; rate_time: Date }>(sql,
    `select rate, source, rate_time from fx_rate_history where base = $1 and quote = $2 ${onlyApi ? "and source like 'api:%'" : ""}
      order by rate_time desc, id desc limit 1`, [base, quote]);
  const api = await newest(true);
  if (api && Date.now() - new Date(api.rate_time).getTime() <= maxAge * 3600e3) {
    return { rate: Number(api.rate), source: api.source, at: api.rate_time, stale: false };
  }
  if ((await getSetting(sql, "fx.fallback")) === "block") return null;
  const last = await newest(false);
  return last ? { rate: Number(last.rate), source: last.source, at: last.rate_time, stale: true } : null;
}

/**
 * Convert an amount in minor units. The margin (fx.margin_bps) is added once, on the converted amount, and the
 * whole result is rounded half-up to a whole minor unit. Callers store `rate`, `source` and `at` with the record
 * they create, so it's never recalculated later.
 */
export async function convert(sql: Sql, amountMinor: number, from: string, to: string):
  Promise<{ amountMinor: number; rate: number | null; source: string; at: Date | null; marginBps: number } | null> {
  if (from === to) return { amountMinor, rate: null, source: "identity", at: null, marginBps: 0 };
  const r = await effectiveRate(sql, from, to);
  if (!r) return null;
  const marginBps = await getSetting(sql, "fx.margin_bps");
  // Integer arithmetic: rate to 8 dp as an integer, then a single rounding step.
  const rate8 = BigInt(Math.round(r.rate * 1e8));
  const raw = BigInt(amountMinor) * rate8 * BigInt(10_000 + marginBps);
  const denom = 100_000_000n * 10_000n;
  return { amountMinor: Number((raw + denom / 2n) / denom), rate: r.rate, source: r.source, at: r.at, marginBps };
}

/** Fetch automatic rates for the configured pairs. Each result is appended to history; nothing is overwritten. */
export async function refreshRates(): Promise<{ provider: string; stored: number; error?: string }> {
  const { name, pairs } = await asService(async (sql) => ({ name: await getSetting(sql, "fx.provider"), pairs: await getSetting(sql, "fx.pairs") }));
  const provider = fxProvider(name);
  if (!provider) return { provider: name, stored: 0 };
  let stored = 0;
  const bases = [...new Set(pairs.map((p) => p.split("/")[0]))];
  try {
    for (const base of bases) {
      const quote = await provider.latest(base);
      await asService(async (sql) => {
        for (const p of pairs.filter((x) => x.startsWith(`${base}/`))) {
          const q = p.split("/")[1];
          const rate = quote.rates[q];
          if (!(rate > 0)) continue;
          await sql.query("insert into fx_rate_history (base, quote, rate, source, rate_time) values ($1, $2, $3, $4, $5)", [base, q, rate, `api:${provider.name}`, quote.at]);
          stored++;
        }
      });
    }
    return { provider: provider.name, stored };
  } catch (err) {
    return { provider: provider.name, stored, error: err instanceof Error ? err.message : String(err) };
  }
}

const rateSchema = z.object({
  base: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code."),
  quote: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code."),
  rate: z.coerce.number().positive("Enter a positive rate.").max(1e6),
  note: text(3, 300, "Reason"),
});

/** Finance sets a manual override. It wins over automatic rates until switched off. Audited and kept in history. */
export async function setManualRate(data: FormData): Promise<void> {
  const admin = await requirePermission("finance.manage");
  const input = parseForm(rateSchema, data);
  if (input.base === input.quote) throw new UserError("Choose two different currencies.");
  await asService(async (sql) => {
    const before = await one<{ rate: string; is_active: boolean }>(sql, "select rate, is_active from fx_rates where base = $1 and quote = $2", [input.base, input.quote]);
    await sql.query(
      `insert into fx_rates (base, quote, rate, set_by, set_at, is_active, note) values ($1, $2, $3, $4, now(), true, $5)
       on conflict (base, quote) do update set rate = excluded.rate, set_by = excluded.set_by, set_at = now(), is_active = true, note = excluded.note`,
      [input.base, input.quote, input.rate, admin.id, input.note]);
    await sql.query("insert into fx_rate_history (base, quote, rate, source, rate_time, set_by, note) values ($1, $2, $3, 'manual', now(), $4, $5)",
      [input.base, input.quote, input.rate, admin.id, input.note]);
    await audit(sql, { actorId: admin.id, action: "fx.override", targetType: "fx_rate", targetId: null, before, after: { pair: `${input.base}/${input.quote}`, rate: input.rate }, reason: input.note });
  });
}

/** Switch an override off so automatic rates apply again. */
export async function clearManualRate(base: string, quote: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  await asService(async (sql) => {
    const r = await sql.query("update fx_rates set is_active = false where base = $1 and quote = $2 and is_active returning rate", [base, quote]);
    if (!r.length) throw new UserError("There's no active override for that pair.");
    await audit(sql, { actorId: admin.id, action: "fx.override_off", targetType: "fx_rate", targetId: null, before: r[0], after: { pair: `${base}/${quote}` } });
  });
}
