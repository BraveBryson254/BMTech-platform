import "server-only";
import { randomUUID } from "node:crypto";
import type { Sql } from "@/server/db";

export type Account =
  | "provider_clearing" | "vendor_payable" | "provider_payable" | "platform_commission"
  | "subscription_revenue" | "payment_fees" | "refunds_payable" | "payouts"
  | "delivery_income" | "discounts" | "tax_payable" | "chargebacks" | "adjustments";

export interface Leg {
  account: Account;
  /** Debit positive, credit negative. */
  amountMinor: number;
  vendorId?: string | null;
  providerId?: string | null;
}

/** Post one balanced transaction. Unbalanced postings are a programming error and abort the caller's transaction. */
export async function post(sql: Sql, legs: Leg[], ref: { type: string; id: string; currency: string; memo?: string; createdBy?: string | null; reverses?: string }): Promise<string> {
  const live = legs.filter((l) => l.amountMinor !== 0);
  const sum = live.reduce((s, l) => s + l.amountMinor, 0);
  if (sum !== 0 || live.some((l) => !Number.isInteger(l.amountMinor))) throw new Error(`Unbalanced ledger posting for ${ref.type} ${ref.id}: ${sum}`);
  const txn = randomUUID();
  for (const l of live) {
    await sql.query(
      `insert into commerce.ledger_entries (txn_id, account, vendor_id, provider_id, amount_minor, currency, ref_type, ref_id, memo, created_by, reverses_txn)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [txn, l.account, l.vendorId ?? null, l.providerId ?? null, l.amountMinor, ref.currency, ref.type, ref.id, ref.memo ?? null, ref.createdBy ?? null, ref.reverses ?? null],
    );
  }
  return txn;
}

/** Balance of an account (credit balances come back positive for liability/revenue accounts when `credit` is set). */
export async function balance(sql: Sql, account: Account, filter: { vendorId?: string; providerId?: string; currency: string }, credit = true): Promise<number> {
  const [row] = await sql.query<{ n: number }>(
    `select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries
      where account = $1 and currency = $2 and ($3::uuid is null or vendor_id = $3) and ($4::uuid is null or provider_id = $4)`,
    [account, filter.currency, filter.vendorId ?? null, filter.providerId ?? null],
  );
  return credit ? -Number(row.n) : Number(row.n);
}

/**
 * Correct a posting by reversal: a new transaction with every leg negated, linked to the original.
 * Entries are never edited or deleted (the table refuses it). A transaction can be reversed once.
 */
export async function reverse(sql: Sql, txnId: string, by: string, memo: string): Promise<string> {
  const legs = await sql.query<{ account: Account; vendor_id: string | null; provider_id: string | null; amount_minor: number; currency: string; ref_type: string; ref_id: string }>(
    "select account, vendor_id, provider_id, amount_minor, currency, ref_type, ref_id from commerce.ledger_entries where txn_id = $1 order by id", [txnId]);
  if (!legs.length) throw new Error(`No ledger transaction ${txnId}`);
  const [{ n }] = await sql.query<{ n: number }>("select count(*)::int n from commerce.ledger_entries where reverses_txn = $1", [txnId]);
  if (n) throw new Error(`Ledger transaction ${txnId} is already reversed`);
  return post(sql, legs.map((l) => ({ account: l.account, amountMinor: -Number(l.amount_minor), vendorId: l.vendor_id, providerId: l.provider_id })),
    { type: legs[0].ref_type, id: legs[0].ref_id, currency: legs[0].currency, memo: `Reversal: ${memo}`, createdBy: by, reverses: txnId });
}
