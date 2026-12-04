// Email Tasks (Trevor, Dec 4 2026: "a way for AI to do the task described in the email once approved").
//
// 1. The support@cardbit.com Apps Script (AI drafts) proposes at most one task per customer email, from the fixed
//    list in TASK_KINDS, through /internal/support-tasks (its own secret). It never acts.
// 2. Staff see the queue in Card Broker (Cardbit → Email Tasks) and Approve or Reject. Card Broker authenticates
//    the staff member and sends their email as the actor (site-admin ops email-tasks / email-task-approve / -reject).
// 3. Approve runs the existing staff action (admin-desk / promos) keyed by "emailtask-<id>", so a double tap or a
//    retry never acts twice. The script then picks up the outcome and fills in the "done" reply as a draft.
//
// Rules:
// - A task only ever touches the account whose email is the sender's address.
// - Account tasks need senderVerified (Gmail's DKIM/SPF/DMARC check passed); only Unsubscribe may run without it.
// - No money moves here: refunds, credits and bonuses stay manual.
// - Delete Account closes the account first, then erases; staff must type the customer's email to confirm, and
//   erase still refuses while cards are in the vault or shipping.
import type { Prisma, PrismaClient } from "@prisma/client";
import { createHash, timingSafeEqual } from "node:crypto";
import { AdminError, cancelPlan, closeAccount, eraseCustomer, exportCustomer } from "../core/admin-desk.server";
import { balanceOf } from "../core/ledger.server";
import { leave } from "../promos/promos.server";
import { unsubscribeAddress, type Fetch } from "../marketing/klaviyo.server";

export const TASK_KINDS = {
  unsubscribe: { label: "Turn Off Marketing Emails And Texts", needsVerified: false, needsAccount: false },
  cancel_plan: { label: "Cancel Pack Pass Renewal", needsVerified: true, needsAccount: true },
  close_account: { label: "Close Account", needsVerified: true, needsAccount: true },
  export_data: { label: "Send A Copy Of Their Data", needsVerified: true, needsAccount: true },
  delete_account: { label: "Delete Account (Close + Erase)", needsVerified: true, needsAccount: true },
} as const;
export type TaskKind = keyof typeof TASK_KINDS;
const isKind = (k: unknown): k is TaskKind => typeof k === "string" && Object.prototype.hasOwnProperty.call(TASK_KINDS, k);

export class EmailTaskError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
  }
}

/** Support script → site auth: Bearer SUPPORT_TASKS_SECRET (32+ chars) and x-cardbit-support: tasks. */
export function supportTasksAuthorized(request: Request, env: NodeJS.ProcessEnv = process.env) {
  const key = env.SUPPORT_TASKS_SECRET;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  return (
    env.CARDBIT_SITE === "on" &&
    !!key &&
    key.length >= 32 &&
    request.headers.get("x-cardbit-support") === "tasks" &&
    timingSafeEqual(hash(request.headers.get("authorization") || ""), hash("Bearer " + key))
  );
}

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const emailOf = (v: unknown) => {
  const e = str(v, 190).toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e) ? e : "";
};

// ---------- Support script side ----------

export async function proposeTask(db: PrismaClient, b: Record<string, unknown>) {
  if (!isKind(b.kind)) throw new EmailTaskError("Unknown task.");
  const fromEmail = emailOf(b.fromEmail);
  if (!fromEmail) throw new EmailTaskError("Missing sender email.");
  const gmailMessageId = str(b.messageId, 120);
  const gmailThreadId = str(b.threadId, 120);
  if (!gmailMessageId || !gmailThreadId) throw new EmailTaskError("Missing Gmail ids.");
  const customer = await db.siteCustomer.findUnique({ where: { email: fromEmail }, select: { id: true } });
  const data = {
    gmailThreadId,
    gmailMessageId,
    kind: b.kind,
    fromEmail,
    senderVerified: b.senderVerified === true,
    verifyNote: str(b.verifyNote, 300) || null,
    subject: str(b.subject, 300) || "(no subject)",
    excerpt: str(b.excerpt, 4000),
    aiReason: str(b.reason, 500) || "Customer asked for this.",
    doneReply: str(b.doneReply, 4000),
    customerId: customer?.id ?? null,
  };
  if (!data.doneReply) throw new EmailTaskError("Missing done reply.");
  const t = await db.siteEmailTask.upsert({ where: { gmailMessageId_kind: { gmailMessageId, kind: b.kind } }, create: data, update: {} });
  return { id: t.id, status: t.status, accountFound: !!t.customerId, approvable: blockReason(t) === null };
}

/** Finished tasks the script hasn't picked up yet (done, rejected, failed). */
export async function pendingOutcomes(db: PrismaClient) {
  const rows = await db.siteEmailTask.findMany({ where: { status: { in: ["done", "rejected", "failed"] }, reportedAt: null }, orderBy: { decidedAt: "asc" }, take: 25 });
  return rows.map((t) => ({ id: t.id, threadId: t.gmailThreadId, messageId: t.gmailMessageId, kind: t.kind, status: t.status, doneReply: t.doneReply, error: t.error, result: t.result }));
}

/** The script has used these outcomes. Personal data exports are dropped from the site once delivered. */
export async function markReported(db: PrismaClient, ids: unknown) {
  const list = (Array.isArray(ids) ? ids : []).map((i) => str(i, 64)).filter(Boolean).slice(0, 50);
  if (!list.length) return { reported: 0 };
  const now = new Date();
  // A failed task can be approved again later, so it stays unreported only until the script has labelled it.
  await db.siteEmailTask.updateMany({ where: { id: { in: list }, kind: "export_data", status: "done" }, data: { result: { delivered: true } } });
  const r = await db.siteEmailTask.updateMany({ where: { id: { in: list }, reportedAt: null }, data: { reportedAt: now } });
  return { reported: r.count };
}

// ---------- Card Broker side ----------

type TaskRow = Prisma.SiteEmailTaskGetPayload<object>;

function blockReason(t: Pick<TaskRow, "kind" | "senderVerified" | "customerId">): string | null {
  const k = TASK_KINDS[t.kind as TaskKind];
  if (!k) return "Unknown task type.";
  if (k.needsVerified && !t.senderVerified) return "Gmail couldn't confirm this email really came from that address. Ask them to write from their account email.";
  if (k.needsAccount && !t.customerId) return "No cardbit.com account uses this email.";
  return null;
}

export async function listTasks(db: PrismaClient, b: Record<string, unknown>) {
  const view = b.view === "done" ? "done" : "open";
  const where = view === "open" ? { status: { in: ["pending", "running", "failed"] } } : { status: { in: ["done", "rejected"] } };
  const rows = await db.siteEmailTask.findMany({ where, orderBy: { createdAt: view === "open" ? "asc" : "desc" }, take: 100 });
  const ids = [...new Set(rows.map((r) => r.customerId).filter((x): x is string => !!x))];
  const customers = new Map((await db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, name: true, closedAt: true, frozenAt: true, createdAt: true } })).map((c) => [c.id, c]));
  const plans = new Map(
    (await db.siteSubscription.findMany({ where: { customerId: { in: ids }, status: { in: ["PENDING", "ACTIVE", "PAST_DUE"] } }, select: { customerId: true, tier: true } })).map((s) => [s.customerId, s.tier]),
  );
  const vault = new Map(
    (await db.siteCopy.groupBy({ by: ["ownerId"], where: { ownerId: { in: ids }, status: { in: ["VAULTED", "SHIP_LOCKED"] } }, _count: { _all: true } })).map((g) => [g.ownerId, g._count._all]),
  );
  const out = [];
  for (const t of rows) {
    const c = t.customerId ? customers.get(t.customerId) : undefined;
    out.push({
      id: t.id,
      kind: t.kind,
      label: TASK_KINDS[t.kind as TaskKind]?.label ?? t.kind,
      status: t.status,
      fromEmail: t.fromEmail,
      senderVerified: t.senderVerified,
      verifyNote: t.verifyNote,
      subject: t.subject,
      excerpt: t.excerpt,
      aiReason: t.aiReason,
      doneReply: t.doneReply,
      blocked: blockReason(t),
      needsConfirmEmail: t.kind === "delete_account",
      error: t.error,
      actor: t.actor,
      decidedAt: t.decidedAt?.toISOString() ?? null,
      createdAt: t.createdAt.toISOString(),
      account: c
        ? {
            id: c.id, email: c.email, name: c.name, joined: c.createdAt.toISOString(), closed: !!c.closedAt, frozen: !!c.frozenAt,
            plan: plans.get(c.id) ?? null, vaultCards: vault.get(c.id) ?? 0, balance: await balanceOf(db, c.id),
          }
        : null,
    });
  }
  return { view, tasks: out };
}

export async function rejectTask(db: PrismaClient, actor: string, b: Record<string, unknown>) {
  const id = str(b.id, 64);
  const r = await db.siteEmailTask.updateMany({
    where: { id, status: { in: ["pending", "failed"] } },
    data: { status: "rejected", actor, decidedAt: new Date(), error: str(b.note, 300) || null, reportedAt: null },
  });
  if (!r.count) throw new EmailTaskError("This task was already handled.", 409);
  return { status: "rejected" };
}

export type ApproveDeps = {
  cancelAtProcessor: (s: import("@prisma/client").SiteSubscription) => Promise<void>;
  sendPlanCanceledEmail: (db: PrismaClient, subscriptionId: string) => Promise<unknown>;
  fetch?: Fetch;
  env?: NodeJS.ProcessEnv;
};

const STALE_RUN_MS = 5 * 60_000;

export async function approveTask(db: PrismaClient, actor: string, b: Record<string, unknown>, deps: ApproveDeps) {
  const id = str(b.id, 64);
  const t = await db.siteEmailTask.findUnique({ where: { id } });
  if (!t) throw new EmailTaskError("No such task.", 404);
  // Card Broker checks the approver's role by kind (Owners for export/delete), so the kind it sent must be this task's.
  if (b.kind !== t.kind) throw new EmailTaskError("This task doesn't match. Refresh and try again.");
  const blocked = blockReason(t);
  if (blocked) throw new EmailTaskError(blocked);
  if (t.kind === "delete_account" && emailOf(b.confirmEmail) !== t.fromEmail) throw new EmailTaskError("Type the customer's email exactly to confirm.");
  // Claim it: one approval runs at a time; a failed task may be approved again; a run stuck 5+ minutes may be retried.
  const claim = await db.siteEmailTask.updateMany({
    where: { id, OR: [{ status: { in: ["pending", "failed"] } }, { status: "running", updatedAt: { lt: new Date(Date.now() - STALE_RUN_MS) } }] },
    data: { status: "running", actor, error: null },
  });
  if (!claim.count) throw new EmailTaskError(t.status === "running" ? "This task is already running." : "This task was already handled.", 409);

  const requestId = `emailtask-${t.id}`;
  const reason = `Email Task: customer asked by email (${t.subject.slice(0, 120)})`;
  try {
    const result = await run(db, actor, t, requestId, reason, deps);
    await db.siteEmailTask.update({ where: { id }, data: { status: "done", result: result as Prisma.InputJsonValue, decidedAt: new Date(), reportedAt: null } });
    return { status: "done", result: t.kind === "export_data" ? { exported: true } : result };
  } catch (e) {
    const msg = e instanceof AdminError || e instanceof EmailTaskError ? e.message : "Something went wrong. Try again, or do it from the customer page.";
    if (!(e instanceof AdminError || e instanceof EmailTaskError)) console.error("[site] email task failed", id, (e as Error).message);
    await db.siteEmailTask.update({ where: { id }, data: { status: "failed", error: msg, decidedAt: new Date(), reportedAt: null } });
    return { status: "failed", error: msg };
  }
}

async function run(db: PrismaClient, actor: string, t: TaskRow, requestId: string, reason: string, deps: ApproveDeps) {
  const customerId = t.customerId;
  switch (t.kind as TaskKind) {
    case "unsubscribe": {
      if (customerId) {
        await leave(db, { id: customerId }, "email", new Date(), "staff");
        await leave(db, { id: customerId }, "sms", new Date(), "staff");
        const prior = await db.siteStaffAction.findUnique({ where: { requestId } });
        if (!prior) await db.siteStaffAction.create({ data: { action: "unsubscribe", actor, customerId, reason, requestId } });
      }
      const k = await unsubscribeAddress({ db, fetch: deps.fetch, env: deps.env }, t.fromEmail);
      return { account: !!customerId, ...k };
    }
    case "cancel_plan": {
      const r = await cancelPlan(db, actor, { customerId, reason, requestId }, deps.cancelAtProcessor);
      if (!r.replay && r.subscriptionId) {
        const s = await db.siteSubscription.findUnique({ where: { id: r.subscriptionId }, select: { provider: true } });
        if (s?.provider !== "comp") await deps.sendPlanCanceledEmail(db, r.subscriptionId);
      }
      if (!r.processorCanceled) throw new EmailTaskError("Marked canceled here, but the payment processor refused. Cancel it in the Stripe or Coinflow dashboard too.");
      return { perksUntil: "perksUntil" in r ? r.perksUntil : null };
    }
    case "close_account": {
      const c = await db.siteCustomer.findUnique({ where: { id: customerId! }, select: { closedAt: true } });
      if (c?.closedAt) return { alreadyClosed: true };
      await closeAccount(db, actor, { customerId, reason, requestId });
      return { closed: true };
    }
    case "export_data":
      return exportCustomer(db, actor, { customerId, reason, requestId });
    case "delete_account": {
      const c = await db.siteCustomer.findUnique({ where: { id: customerId! }, select: { closedAt: true } });
      if (!c?.closedAt) await closeAccount(db, actor, { customerId, reason, requestId: requestId + "-close" });
      const r = await eraseCustomer(db, actor, { customerId, reason, requestId, confirmEmail: t.fromEmail });
      // Erase leaves the Klaviyo profile for staff; at least make sure no marketing reaches the old address.
      const k = await unsubscribeAddress({ db, fetch: deps.fetch, env: deps.env }, t.fromEmail).catch(() => ({ klaviyo: "failed" as const }));
      return { erased: true, ...("klaviyo" in r ? { staffTodo: r.klaviyo } : {}), ...k };
    }
  }
}

// ---------- Read-only account lookup for AI drafts (Trevor, Dec 4 2026: "the AI actually looks into the issue") ----------

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : null);

/**
 * What the support AI may see when it drafts a reply: the sender's own account only, and only when Gmail confirmed
 * the sender (senderVerified). Read-only. No payment details, IPs, devices, full addresses, staff notes or risk
 * reasons; card values only as the Cardbits the customer paid or got.
 */
export async function lookupAccount(db: PrismaClient, b: Record<string, unknown>) {
  const email = emailOf(b.fromEmail);
  if (!email) throw new EmailTaskError("Missing sender email.");
  if (b.senderVerified !== true) return { found: false, reason: "sender_not_verified" };
  const c = await db.siteCustomer.findUnique({ where: { email } });
  const wl = await db.siteWaitlist.findFirst({ where: { email }, select: { createdAt: true, customerId: true, phone: true } });
  if (!c) return { found: false, reason: "no_account", waitlist: wl ? { joined: day(wl.createdAt), gaveTextNumber: !!wl.phone } : null };
  const where = { customerId: c.id };
  const [marketing, ledger, topups, openings, shipments, subs, vaultCount] = await Promise.all([
    db.siteMarketing.findUnique({ where }),
    db.siteLedger.findMany({ where, orderBy: { createdAt: "desc" }, take: 30, select: { createdAt: true, delta: true, balanceAfter: true, kind: true, note: true } }),
    db.siteTopup.findMany({ where, orderBy: { createdAt: "desc" }, take: 10, select: { createdAt: true, cents: true, baseBits: true, bonusBits: true, status: true, provider: true, taxCents: true } }),
    db.siteOpening.findMany({ where, orderBy: { createdAt: "desc" }, take: 15, select: { createdAt: true, packId: true, priceBits: true, revealedAt: true, reversedAt: true, demo: true } }),
    db.siteShipment.findMany({
      where, orderBy: { createdAt: "desc" }, take: 5,
      select: { createdAt: true, status: true, cardCount: true, feeKind: true, carrier: true, service: true, trackingNumber: true, trackingUrl: true, trackingStatus: true, trackingDetail: true, processBy: true, shippedAt: true, deliveredAt: true, canceledAt: true, holdUntil: true, approvalNeeded: true, approvedAt: true, toAddress: true },
    }),
    db.siteSubscription.findMany({ where, orderBy: { createdAt: "desc" }, take: 3, select: { tier: true, status: true, currentPeriodEnd: true, canceledAt: true, provider: true } }),
    db.siteCopy.count({ where: { ownerId: c.id, status: "VAULTED" } }),
  ]);
  const packs = new Map((await db.sitePack.findMany({ where: { id: { in: [...new Set(openings.map((o) => o.packId))] } }, select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  const cityState = (a: unknown) => {
    const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
    return [o.city, o.state].filter(Boolean).join(", ") || null;
  };
  return {
    found: true,
    account: {
      joined: day(c.createdAt), signupMethod: c.signupMethod, username: c.username,
      closed: !!c.closedAt, frozen: !!c.frozenAt, shippingUnderReview: c.riskStatus === "review",
    },
    balanceCardbits: await balanceOf(db, c.id),
    cardsInVault: vaultCount,
    marketing: marketing && {
      emailSubscribed: !!marketing.emailOptInAt && (!marketing.emailOptOutAt || marketing.emailOptOutAt < marketing.emailOptInAt),
      textNumberGiven: !!marketing.smsPhone, textConfirmed: !!marketing.smsConfirmedAt, textOptedOut: !!marketing.smsOptOutAt,
    },
    waitlist: wl ? { joined: day(wl.createdAt), foundingClaimed: wl.customerId === c.id } : null,
    passPlans: subs.map((s) => ({ tier: s.tier, status: s.status, renewsOrEnds: day(s.currentPeriodEnd), canceledAt: day(s.canceledAt), staffTestPass: s.provider === "comp" })),
    topups: topups.map((t) => ({ at: day(t.createdAt), usd: (t.cents / 100).toFixed(2), salesTaxUsd: (t.taxCents / 100).toFixed(2), cardbits: t.baseBits, bonusCardbits: t.bonusBits, status: t.status, via: t.provider })),
    recentActivity: ledger.map((l) => ({ at: day(l.createdAt), change: l.delta, balanceAfter: l.balanceAfter, kind: l.kind, note: l.note })),
    packOpenings: openings.map((o) => ({ at: day(o.createdAt), pack: packs.get(o.packId) ?? o.packId, cardbits: o.priceBits, revealed: !!o.revealedAt, reversed: !!o.reversedAt, demo: o.demo })),
    shipments: shipments.map((s) => ({
      requested: day(s.createdAt), status: s.status, cards: s.cardCount, fee: s.feeKind, shipTo: cityState(s.toAddress), processBy: day(s.processBy),
      carrier: s.carrier, service: s.service, tracking: s.trackingNumber, trackingUrl: s.trackingUrl, trackingStatus: s.trackingStatus, trackingDetail: s.trackingDetail,
      shipped: day(s.shippedAt), delivered: day(s.deliveredAt), canceled: day(s.canceledAt),
      onHoldUntil: s.holdUntil && s.holdUntil > new Date() ? day(s.holdUntil) : null, waitingForStaffCheck: s.approvalNeeded && !s.approvedAt,
    })),
  };
}
