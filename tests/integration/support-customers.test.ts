import { beforeAll, describe, expect, it } from "vitest";
import { addCustomerNote, customerProfile, searchCustomers, setCustomerStatus } from "@/server/admin/customers";
import { viewerById } from "@/server/auth/session";
import { asService, one } from "@/server/db";
import { customerReply, escalateTicket, myTicket, myTickets, openTicket, staffReply, staffTicket, ticketQueue, updateTicket } from "@/server/support";
import { form } from "../helpers/files";
import { makeUser } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let superId: string, opsId: string, supportId: string;
beforeAll(async () => {
  superId = (await makeUser({ role: "super_admin" })).id;
  opsId = (await makeUser({ role: "operations" })).id;
  supportId = (await makeUser({ role: "support" })).id;
});

const ticket = (over: Record<string, string> = {}) => form({ topic: "order", subject: "Where is my walker?", refNumber: "", body: "It was due on Monday and hasn't arrived.", ...over });

describe("support role", () => {
  it("answers tickets and has no finance, verification or customer-admin access", async () => {
    const v = (await viewerById(supportId))!;
    expect([...v.permissions]).toEqual(["support.manage"]);
  });
});

describe("support desk", () => {
  it("runs a ticket from opening to resolution, keeping internal notes from the customer", async () => {
    const customer = await makeUser();
    const me = await actAs(customer.id);
    const id = await openTicket(me, ticket());
    await actAs(supportId);
    expect((await ticketQueue({ view: "unassigned" })).some((t) => t.id === id)).toBe(true);

    await staffReply(id, "Checking with the vendor for you; please confirm your phone is reachable.", false);
    await staffReply(id, "Vendor says courier delayed; follow up tomorrow.", true);
    const row = (await asService((sql) => one<{ status: string; assigned_to: string; first_response_at: Date | null }>(sql, "select status, assigned_to, first_response_at from support_tickets where id = $1", [id])))!;
    expect(row).toMatchObject({ status: "awaiting_customer", assigned_to: supportId });
    expect((await ticketQueue({ view: "mine" })).map((t) => t.id)).toContain(id);
    expect(row.first_response_at).not.toBeNull();

    const mine = (await myTicket(me, id))!;
    expect(mine.messages.map((m) => m.body)).not.toContain("Vendor says courier delayed; follow up tomorrow.");
    expect(mine.messages).toHaveLength(2);
    expect((await staffTicket(id))!.messages.filter((m) => m.internal)).toHaveLength(1);

    await customerReply(me, id, "Yes, same number.");
    expect(await asService((sql) => one(sql, "select status from support_tickets where id = $1", [id]))).toEqual({ status: "open" });

    await actAs(supportId);
    await expect(updateTicket(id, { status: "resolved" })).rejects.toThrow(/resolution/);
    await updateTicket(id, { status: "resolved", resolution: "Delivered on Wednesday; vendor apologised for the delay." });
    expect((await myTicket(me, id))!.t).toMatchObject({ status: "resolved", resolution: expect.stringMatching(/Delivered/) });
    // A customer reply reopens a resolved ticket; a closed one stays closed.
    await customerReply(me, id, "Thanks, but one wheel is broken.");
    expect(await asService((sql) => one(sql, "select status, resolved_at from support_tickets where id = $1", [id]))).toEqual({ status: "open", resolved_at: expect.any(Date) });
    await actAs(supportId);
    await updateTicket(id, { status: "closed" });
    await expect(customerReply(me, id, "Hello?")).rejects.toThrow(/closed/);
  });

  it("isolates customers, limits open tickets and starts complaints at high priority", async () => {
    const a = await actAs((await makeUser()).id);
    const b = await actAs((await makeUser()).id);
    const id = await openTicket(a, ticket({ topic: "complaint", subject: "Rude technician" }));
    expect(await asService((sql) => one(sql, "select priority from support_tickets where id = $1", [id]))).toEqual({ priority: "high" });
    expect(await myTicket(b, id)).toBeNull();
    expect(await myTickets(b)).toHaveLength(0);
    await expect(customerReply(b, id, "Not mine")).rejects.toThrow(/not found/);
    for (let i = 0; i < 4; i++) await openTicket(a, ticket({ subject: `Question number ${i}` }));
    await expect(openTicket(a, ticket())).rejects.toThrow(/5 open requests/);
    await expect(openTicket(a, ticket({ topic: "nonsense" }))).rejects.toThrow();
  });

  it("escalates to the right team without granting support those permissions, and keeps assignment to support staff", async () => {
    const me = await actAs((await makeUser()).id);
    const id = await openTicket(me, ticket({ topic: "payment", subject: "Charged twice" }));
    await actAs(supportId);
    await expect(escalateTicket(id, "finance.manage", "short")).rejects.toThrow();
    await escalateTicket(id, "finance.manage", "Customer shows two M-Pesa messages for one order.");
    expect(await asService((sql) => one(sql, "select status, priority from support_tickets where id = $1", [id]))).toEqual({ status: "escalated", priority: "high" });
    const finance = await asService((sql) => sql.query<{ user_id: string }>(
      "select user_id from notifications where template = 'support.escalated' and link = $1", [`/admin/support/${id}`]));
    expect(finance.map((n) => n.user_id)).toContain(superId);
    await expect(updateTicket(id, { assignee: opsId })).resolves.toBeUndefined(); // operations has support.manage
    const plain = await makeUser();
    await expect(updateTicket(id, { assignee: plain.id })).rejects.toThrow(/can't take/);
    await actAs(plain.id);
    await expect(ticketQueue()).rejects.toThrow(/access/i);
  });
});

describe("customer administration", () => {
  it("finds, notes, suspends and reactivates customers with reasons, signing them out", async () => {
    const c = await makeUser();
    await asService((sql) => sql.query("insert into sessions (user_id, token_hash, expires_at) values ($1, $2, now() + interval '1 day')", [c.id, Buffer.from(c.id)]));
    await actAs(supportId);
    await expect(searchCustomers(c.email)).rejects.toThrow(/access/i);
    await actAs(opsId);
    expect((await searchCustomers(c.email.toUpperCase())).map((r) => r.id)).toEqual([c.id]);

    await addCustomerNote(c.id, "Called about delivery address; prefers WhatsApp.");
    await expect(setCustomerStatus(c.id, { action: "suspend", reason: "spam" })).rejects.toThrow();
    await setCustomerStatus(c.id, { action: "suspend", reason: "Repeated chargebacks under review by finance." });
    expect(await viewerById(c.id)).toBeNull();
    expect(await asService((sql) => one(sql, "select count(*)::int n from sessions where user_id = $1", [c.id]))).toEqual({ n: 0 });
    await expect(setCustomerStatus(c.id, { action: "suspend", reason: "Again for the same thing." })).rejects.toThrow(/already/);

    const p = (await customerProfile(c.id))!;
    expect(p.u).toMatchObject({ status: "suspended", status_reason: expect.stringMatching(/chargebacks/) });
    expect(p.notes).toHaveLength(1);
    expect(p.events.map((e) => e.action)).toEqual(expect.arrayContaining(["customer.suspend", "customer.note"]));

    await setCustomerStatus(c.id, { action: "reactivate", reason: "Finance cleared the account after review." });
    expect(await viewerById(c.id)).not.toBeNull();
  });

  it("protects admin accounts and the acting admin", async () => {
    await actAs(opsId);
    await expect(setCustomerStatus(opsId, { action: "suspend", reason: "Testing self-suspension." })).rejects.toThrow(/own account/);
    await expect(setCustomerStatus(supportId, { action: "suspend", reason: "Operations cannot do this." })).rejects.toThrow(/Super Admin/);
    await actAs(superId);
    await setCustomerStatus(supportId, { action: "suspend", reason: "Left the company this week." });
    await setCustomerStatus(supportId, { action: "reactivate", reason: "Rehired after the review period." });
  });
});
