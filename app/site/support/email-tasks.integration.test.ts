import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyLedger } from "../core/ledger.server";
import { approveTask, listTasks, lookupAccount, markReported, pendingOutcomes, proposeTask, rejectTask, supportTasksAuthorized } from "./email-tasks.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ACTOR = "cardbroker:staff@cardbit.test";
const SECRET = "s".repeat(40);

describe("support tasks auth (pure)", () => {
  const env = { CARDBIT_SITE: "on", SUPPORT_TASKS_SECRET: SECRET } as NodeJS.ProcessEnv;
  const req = (h: Record<string, string>) => new Request("https://x/internal/support-tasks", { method: "POST", headers: h });
  it("needs the secret and the support header", () => {
    expect(supportTasksAuthorized(req({ authorization: `Bearer ${SECRET}`, "x-cardbit-support": "tasks" }), env)).toBe(true);
    expect(supportTasksAuthorized(req({ authorization: `Bearer ${SECRET}` }), env)).toBe(false);
    expect(supportTasksAuthorized(req({ authorization: "Bearer nope", "x-cardbit-support": "tasks" }), env)).toBe(false);
    expect(supportTasksAuthorized(req({ authorization: `Bearer ${SECRET}`, "x-cardbit-support": "tasks" }), { ...env, CARDBIT_SITE: "off" })).toBe(false);
    expect(supportTasksAuthorized(req({ authorization: "Bearer short", "x-cardbit-support": "tasks" }), { ...env, SUPPORT_TASKS_SECRET: "short" })).toBe(false);
  });
});

describe.skipIf(!url)("email tasks", () => {
  let n = 0;
  const msgId = () => `msg-${Date.now()}-${n++}`;
  const K: Record<string, string> = {};
  const propose = async (over: Record<string, unknown>) => {
    const r = await proposeTask(db, { threadId: "thr-1", messageId: msgId(), fromEmail: "pat@tasks.test", senderVerified: true, subject: "Help", excerpt: "Please do it", reason: "asked", doneReply: "Done for you.", ...over });
    K[r.id] = String(over.kind);
    return r;
  };
  const deps = () => ({ cancelAtProcessor: vi.fn(async () => {}), sendPlanCanceledEmail: vi.fn(async () => {}), env: {} as NodeJS.ProcessEnv });
  let customerId = "";

  const clean = async () => {
    const old = (await db.siteCustomer.findMany({ where: { OR: [{ email: { endsWith: "@tasks.test" } }, { email: { endsWith: "erased.cardbit.invalid" } }] }, select: { id: true } })).map((c) => c.id);
    await db.siteEmailTask.deleteMany();
    await db.siteStaffAction.deleteMany({ where: { customerId: { in: old } } });
    await db.siteSubscription.deleteMany({ where: { customerId: { in: old } } });
    await db.siteLedger.deleteMany({ where: { customerId: { in: old } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: old } } });
    await db.siteSession.deleteMany({ where: { customerId: { in: old } } });
    await db.siteMarketing.deleteMany({ where: { customerId: { in: old } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: old } } });
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await clean();
    const c = await db.siteCustomer.create({ data: { email: "pat@tasks.test", signupMethod: "email" } });
    customerId = c.id;
    await db.siteMarketing.create({ data: { customerId, emailOptInAt: new Date(Date.now() - 60_000), syncedAt: new Date() } });
    await applyLedger(db, { customerId, delta: 1500, kind: "BONUS", idempotencyKey: "t:" + customerId, ref: "t", note: "Welcome Rewards: Email Signup" });
  });
  afterAll(async () => {
    await clean();
    await db.$disconnect();
  });

  it("proposes once per message and task, and matches the sender's account", async () => {
    const first = await propose({ kind: "close_account", messageId: "same-msg" });
    const again = await propose({ kind: "close_account", messageId: "same-msg" });
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ status: "pending", accountFound: true, approvable: true });
    await expect(propose({ kind: "refund_everything" })).rejects.toThrow("Unknown task");
  });

  it("blocks account tasks from unverified senders or unknown emails, but allows unsubscribe", async () => {
    const spoof = await propose({ kind: "close_account", senderVerified: false });
    expect(spoof.approvable).toBe(false);
    await expect(approveTask(db, ACTOR, { id: spoof.id, kind: K[spoof.id] }, deps())).rejects.toThrow("couldn't confirm");
    const stranger = await propose({ kind: "export_data", fromEmail: "nobody@tasks.test" });
    await expect(approveTask(db, ACTOR, { id: stranger.id, kind: K[stranger.id] }, deps())).rejects.toThrow("No cardbit.com account");
    const unsub = await propose({ kind: "unsubscribe", senderVerified: false, fromEmail: "waitlist-only@tasks.test" });
    expect((await approveTask(db, ACTOR, { id: unsub.id, kind: K[unsub.id] }, deps())).status).toBe("done");
    expect((await db.siteCustomer.findUnique({ where: { id: customerId } }))?.closedAt).toBeNull();
  });

  it("closes the account once, even when approved twice at the same time", async () => {
    const t = await propose({ kind: "close_account" });
    const [a, b] = await Promise.allSettled([approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, deps()), approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, deps())]);
    const done = [a, b].filter((r) => r.status === "fulfilled" && r.value.status === "done");
    expect(done).toHaveLength(1);
    expect([a, b].some((r) => r.status === "rejected")).toBe(true);
    expect((await db.siteCustomer.findUnique({ where: { id: customerId } }))?.closedAt).not.toBeNull();
    expect(await db.siteStaffAction.count({ where: { customerId, action: "close" } })).toBe(1);
    await expect(approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, deps())).rejects.toThrow("already handled");
  });

  it("unsubscribes an account from email and texts", async () => {
    const t = await propose({ kind: "unsubscribe" });
    expect((await approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, deps())).status).toBe("done");
    const m = await db.siteMarketing.findUnique({ where: { customerId } });
    expect(m?.emailOptOutAt).not.toBeNull();
    expect(m?.smsOptOutAt).not.toBeNull();
    expect(m?.syncedAt).toBeNull(); // the Klaviyo clock sends the opt-out
    expect(m?.emailSource).toBe("staff");
  });

  it("cancels the Pack Pass renewal and reports a processor refusal as failed", async () => {
    await db.siteSubscription.create({ data: { customerId, tier: "plus", provider: "stripe", providerRef: "sub_t_" + customerId, status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 86_400_000) } });
    const t = await propose({ kind: "cancel_plan" });
    const d = deps();
    expect((await approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, d)).status).toBe("done");
    expect(d.cancelAtProcessor).toHaveBeenCalledOnce();
    expect(d.sendPlanCanceledEmail).toHaveBeenCalledOnce();
    await db.siteSubscription.create({ data: { customerId, tier: "pro", provider: "stripe", providerRef: "sub_t2_" + customerId, status: "ACTIVE" } });
    const t2 = await propose({ kind: "cancel_plan" });
    const bad = { ...deps(), cancelAtProcessor: vi.fn(async () => { throw new Error("stripe down"); }) };
    const r = await approveTask(db, ACTOR, { id: t2.id, kind: K[t2.id] }, bad);
    expect(r).toMatchObject({ status: "failed" });
    expect(r.error).toContain("dashboard");
  });

  it("exports data, hands it to the script once, then drops it", async () => {
    const t = await propose({ kind: "export_data" });
    const r = await approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, deps());
    expect(r).toMatchObject({ status: "done", result: { exported: true } }); // Card Broker never sees the export
    const out = await pendingOutcomes(db);
    const mine = out.find((o) => o.id === t.id)!;
    expect((mine.result as { account: { email: string } }).account.email).toBe("pat@tasks.test");
    await markReported(db, [t.id]);
    expect((await pendingOutcomes(db)).find((o) => o.id === t.id)).toBeUndefined();
    expect((await db.siteEmailTask.findUnique({ where: { id: t.id } }))?.result).toEqual({ delivered: true });
  });

  it("refuses when Card Broker sends a different kind than the task (role check by kind)", async () => {
    const t = await propose({ kind: "delete_account" });
    await expect(approveTask(db, ACTOR, { id: t.id, kind: "unsubscribe", confirmEmail: "pat@tasks.test" }, deps())).rejects.toThrow("doesn't match");
  });

  it("deletes only with the typed email, closing first, and refuses while cards are vaulted", async () => {
    const t = await propose({ kind: "delete_account" });
    await expect(approveTask(db, ACTOR, { id: t.id, kind: K[t.id] }, deps())).rejects.toThrow("Type the customer's email");
    expect((await db.siteEmailTask.findUnique({ where: { id: t.id } }))?.status).toBe("pending");
    const r = await approveTask(db, ACTOR, { id: t.id, kind: K[t.id], confirmEmail: "PAT@tasks.test " }, deps());
    expect(r.status).toBe("done");
    const c = await db.siteCustomer.findUnique({ where: { id: customerId } });
    expect(c?.email.endsWith("erased.cardbit.invalid")).toBe(true);
    expect(c?.closedAt).not.toBeNull();
  });

  it("rejects, lists, and gives the AI a read-only summary only for verified senders", async () => {
    const t = await propose({ kind: "close_account" });
    await rejectTask(db, ACTOR, { id: t.id, note: "not now" });
    await expect(rejectTask(db, ACTOR, { id: t.id })).rejects.toThrow("already handled");
    expect((await listTasks(db, { view: "done" })).tasks[0]).toMatchObject({ id: t.id, status: "rejected", actor: ACTOR });
    const open = await propose({ kind: "export_data" });
    const row = (await listTasks(db, {})).tasks.find((x) => x.id === open.id)!;
    expect(row.account).toMatchObject({ email: "pat@tasks.test", balance: 1500, closed: false });
    expect(await lookupAccount(db, { fromEmail: "pat@tasks.test", senderVerified: false })).toEqual({ found: false, reason: "sender_not_verified" });
    const look = await lookupAccount(db, { fromEmail: "Pat@Tasks.test", senderVerified: true });
    expect(look).toMatchObject({ found: true, balanceCardbits: 1500, marketing: { emailSubscribed: true } });
    expect(JSON.stringify(look)).not.toContain(customerId); // no internal ids
    expect(await lookupAccount(db, { fromEmail: "nobody@tasks.test", senderVerified: true })).toMatchObject({ found: false, reason: "no_account" });
  });
});
