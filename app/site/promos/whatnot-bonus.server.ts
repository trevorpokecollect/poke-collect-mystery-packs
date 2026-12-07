// Whatnot Welcome Bonus (Trevor, Dec 4 2026): "people can earn 2000 cardbits for signing up for Whatnot, then making
// any purchase with their whatnot credit on our marketplace. Then they enter their whatnot username and order number."
//
// The Whatnot side is Poke-Collect's: its invite link (whatnot.com/invite/pokecollectcards, $25 new-buyer credit) and
// its own Whatnot shop and shows. Cardbit doesn't sell or stream on Whatnot.
//
// Verification is by hand. Whatnot gives sellers no list of who used an invite link, and its API license bars using
// buyer data for rewards, so nothing here calls Whatnot. Staff open Poke-Collect's Seller Hub, find the order number,
// check the buyer's username matches, and tap Approve (or Deny with a reason) in Card Broker → Customers → Whatnot Bonus.
//
// Rules:
// - One claim per Cardbit account, per Whatnot username and per order number (unique keys, kept after a denial).
// - One 10-digit Whatnot order number placed after launch (whatnotMinOrder), checked when the claim is sent.
// - 18+, US only, not in an excluded state (the state they pick and, when known, the request's connection).
// - A denied claim can be fixed and sent again, up to MAX_ATTEMPTS in total.
// - Approving credits promotional Cardbits (ledger kind BONUS, ref promo:whatnot) exactly once per claim. Never paid funds.
import { Prisma, type PrismaClient, type SiteCustomer } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { confirmSiteAge, siteAgeConfirmed } from "../core/age.server";
import { addNotice } from "../engage/notices.server";
import { EXCLUDED_STATES, US_STATES, type GeoLookup } from "../region.server";

export const WHATNOT_BONUS_BITS = 2000;
export const MAX_ATTEMPTS = 3;
/** On unless SITE_WHATNOT_BONUS=off (hides the claim form and stops new claims; staff can still review). */
export const whatnotBonusOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_WHATNOT_BONUS !== "off";
export const LEDGER_REF = "promo:whatnot";
/**
 * Whatnot order numbers are 10 digits and count up over time (about 1,621.8M on Dec 4 2026, 1,625.2M on Dec 6), so a
 * number below this floor was placed before the bonus launched (Dec 4 2026 ~9:20 PM CT). Trevor, Dec 6 2026: most
 * denied claims were old orders or made-up numbers; reject those at the form. SITE_WHATNOT_MIN_ORDER overrides.
 */
export const WHATNOT_MIN_ORDER_DEFAULT = 1_621_500_000;
export const whatnotMinOrder = (env: NodeJS.ProcessEnv = process.env) => {
  const n = Number(env.SITE_WHATNOT_MIN_ORDER);
  return Number.isSafeInteger(n) && n > 0 ? n : WHATNOT_MIN_ORDER_DEFAULT;
};
/** "Order #1625180811" → "1625180811"; anything that isn't exactly one 10-digit number → null. */
export function whatnotOrderDigits(raw: unknown) {
  const digits = String(raw ?? "").replace(/^\s*(order)?\s*#?\s*/i, "").replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}
const TZ = "America/Chicago";

export class WhatnotClaimError extends Error {
  constructor(message: string, readonly status = 422, readonly field?: "username" | "order" | "state" | "age") {
    super(message);
    this.name = "WhatnotClaimError";
  }
}

/** "@Poke_Fan.22 " → "Poke_Fan.22". Whatnot usernames are letters, numbers, dots, dashes and underscores. */
export function cleanUsername(raw: unknown) {
  return String(raw ?? "").trim().replace(/^@+/, "").replace(/\s+/g, "").slice(0, 60);
}
export const usernameOk = (u: string) => /^[A-Za-z0-9._-]{2,40}$/.test(u);
/** "#ab-1234 5678" → "AB12345678" (what duplicates are matched on). */
export const orderKeyOf = (raw: unknown) => String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40);
export const cleanOrder = (raw: unknown) => String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
const allowedState = (s: string) => US_STATES.has(s) && !(EXCLUDED_STATES as readonly string[]).includes(s);
export const ALLOWED_STATES = [...US_STATES].filter(allowedState).sort();

export type ClaimView = {
  id: string;
  status: "PENDING" | "APPROVED" | "DENIED";
  username: string;
  orderNumber: string;
  state: string;
  bits: number;
  attempts: number;
  canResubmit: boolean;
  denyReason: string | null;
  submittedAt: string;
  reviewedAt: string | null;
};

const view = (c: Prisma.SiteWhatnotClaimGetPayload<object>): ClaimView => ({
  id: c.id,
  status: c.status as ClaimView["status"],
  username: c.username,
  orderNumber: c.orderNumber,
  state: c.state,
  bits: c.bits,
  attempts: c.attempts,
  canResubmit: c.status === "DENIED" && c.attempts < MAX_ATTEMPTS,
  denyReason: c.denyReason,
  submittedAt: c.submittedAt.toISOString(),
  reviewedAt: c.reviewedAt?.toISOString() ?? null,
});

/** This collector's claim, if any. */
export async function myClaim(db: PrismaClient, customerId: string) {
  const c = await db.siteWhatnotClaim.findUnique({ where: { customerId } });
  return c ? view(c) : null;
}

export type ClaimInput = { username?: unknown; orderNumber?: unknown; state?: unknown; age?: unknown };
type Customer = Pick<SiteCustomer, "id" | "frozenAt" | "closedAt" | "signupMethod">;

/**
 * Send (or, after a denial, resend) a claim for staff review. Throws WhatnotClaimError with a customer-facing reason.
 * `geo` checks the request's connection like other promotions; an unknown location doesn't block.
 */
export async function submitClaim(
  db: PrismaClient,
  customer: Customer,
  input: ClaimInput,
  opts: { ip?: string | null; geo?: GeoLookup | null; now?: Date; env?: NodeJS.ProcessEnv } = {},
): Promise<ClaimView> {
  const now = opts.now ?? new Date();
  if (!whatnotBonusOn(opts.env)) throw new WhatnotClaimError("The Whatnot Welcome Bonus Is Paused Right Now.", 403);
  if (customer.frozenAt || customer.closedAt) throw new WhatnotClaimError("This Account Can't Claim Bonuses Right Now. Contact Support@cardbit.com.", 403);
  if (customer.signupMethod === "demo") throw new WhatnotClaimError("Demo Accounts Can't Claim Bonuses.", 403);

  const username = cleanUsername(input.username);
  const typedOrder = cleanOrder(input.orderNumber);
  const orderDigits = whatnotOrderDigits(typedOrder);
  const orderNumber = orderDigits ?? typedOrder;
  const orderKey = orderKeyOf(orderNumber);
  const state = String(input.state ?? "").trim().toUpperCase();
  if (!usernameOk(username)) throw new WhatnotClaimError("Enter Your Whatnot Username (Letters, Numbers, Dots, Dashes or Underscores).", 400, "username");
  if (orderKey.length < 4) throw new WhatnotClaimError("Enter the Order Number From Your Whatnot Purchase.", 400, "order");
  if (!orderDigits) throw new WhatnotClaimError("Enter One Whatnot Order Number: the 10 Digits After \"Order #\" in Your Order Details.", 400, "order");
  if (Number(orderDigits) < whatnotMinOrder(opts.env))
    throw new WhatnotClaimError("That Order Was Placed Before the Whatnot Welcome Bonus Started on December 4, 2026. Only a New Purchase From Poke-Collect's Whatnot Shop Counts.", 422, "order");
  if (!US_STATES.has(state)) throw new WhatnotClaimError("Choose Your State.", 400, "state");
  if (!allowedState(state)) throw new WhatnotClaimError(`Cardbit Bonuses Aren't Available in ${state}. They're Open to US Collectors Outside ${EXCLUDED_STATES.join(", ")}.`, 403, "state");

  let ipRegion: string | null = null;
  if (opts.geo && opts.ip) {
    const found = await opts.geo(opts.ip).catch(() => null);
    if (found?.country) {
      ipRegion = String(found.region ?? "").toUpperCase() || null;
      if (found.country.toUpperCase() !== "US" || (ipRegion && (EXCLUDED_STATES as readonly string[]).includes(ipRegion)))
        throw new WhatnotClaimError(`Your Connection Looks Like It's Outside the Area Where Cardbit Bonuses Are Available (US, Outside ${EXCLUDED_STATES.join(", ")}).`, 403, "state");
    }
  }

  if (!(await siteAgeConfirmed(db, customer.id))) {
    if (input.age !== true && input.age !== "on" && input.age !== "1") throw new WhatnotClaimError("Confirm You're 18 or Older.", 400, "age");
    await confirmSiteAge(db, customer.id, "prompt");
  }

  const prior = await db.siteWhatnotClaim.findUnique({ where: { customerId: customer.id } });
  if (prior?.status === "PENDING") throw new WhatnotClaimError("Your Claim Is Already Waiting for a Staff Check.", 409);
  if (prior?.status === "APPROVED") throw new WhatnotClaimError("You've Already Received the Whatnot Welcome Bonus. It's One Per Account.", 409);
  if (prior && prior.attempts >= MAX_ATTEMPTS) throw new WhatnotClaimError("This Claim Can't Be Sent Again. Contact Support@cardbit.com If You Think It's a Mistake.", 409);

  const data = { username, usernameKey: username.toLowerCase(), orderNumber, orderKey, state, ipRegion, status: "PENDING", bits: WHATNOT_BONUS_BITS, denyReason: null, reviewedBy: null, reviewedAt: null, submittedAt: now, suggestion: null, suggestionReason: null, suggestionNotes: null, suggestedBy: null, suggestedAt: null };
  try {
    const row = prior
      ? await db.siteWhatnotClaim.update({ where: { id: prior.id, status: "DENIED" }, data: { ...data, attempts: { increment: 1 } } })
      : await db.siteWhatnotClaim.create({ data: { ...data, customerId: customer.id } });
    return view(row);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = String((e.meta as { target?: unknown } | undefined)?.target ?? "");
      if (target.includes("usernameKey")) throw new WhatnotClaimError("That Whatnot Username Has Already Been Used for a Claim. It's One Per Whatnot Account.", 409, "username");
      if (target.includes("orderKey")) throw new WhatnotClaimError("That Order Number Has Already Been Used for a Claim.", 409, "order");
      throw new WhatnotClaimError("You Already Have a Claim. Refresh the Page.", 409);
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") throw new WhatnotClaimError("Your Claim Changed While You Were Editing. Refresh the Page.", 409);
    throw e;
  }
}

// ---------- Staff (Card Broker → Customers → Whatnot Bonus, through /internal/site-admin) ----------

const monthOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }); // "2026-12"

const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // "2026-12-05"

/**
 * Every approved claim, lean, for Card Broker's monthly bill to Poke-Collect (Trevor, Dec 4 2026: Poke-Collect gets the
 * Whatnot referral and the sale, so Cardbit bills it for the bonus Cardbits) and the Profit tab offset. Days and months
 * are Central, by approval time.
 */
export async function billClaims(db: PrismaClient) {
  const rows = await db.siteWhatnotClaim.findMany({
    where: { status: "APPROVED", reviewedAt: { not: null } },
    orderBy: { reviewedAt: "asc" },
    select: { id: true, customerId: true, username: true, orderNumber: true, bits: true, reviewedAt: true, reviewedBy: true, submittedAt: true },
    take: 50_000,
  });
  const ids = [...new Set(rows.map((r) => r.customerId))];
  const people = ids.length ? await db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, createdAt: true } }) : [];
  const who = new Map(people.map((p) => [p.id, p]));
  return {
    bitsPerClaim: WHATNOT_BONUS_BITS,
    claims: rows.map((r) => {
      const p = who.get(r.customerId);
      return {
        id: r.id,
        day: dayOf(r.reviewedAt!),
        month: monthOf(r.reviewedAt!),
        approvedAt: r.reviewedAt!.toISOString(),
        approvedBy: r.reviewedBy,
        username: r.username,
        orderNumber: r.orderNumber,
        bits: r.bits,
        email: p?.email ?? null,
        joined: p?.createdAt.toISOString() ?? null,
      };
    }),
  };
}

/** Claims for the review queue plus the counts Trevor compares against Poke-Collect's $25 Whatnot referral payouts. */
export async function listClaims(db: PrismaClient, input: { view?: unknown; q?: unknown } = {}) {
  const v = String(input.view ?? "pending");
  const status = v === "approved" ? "APPROVED" : v === "denied" ? "DENIED" : v === "all" ? undefined : "PENDING";
  const q = String(input.q ?? "").trim().replace(/^@/, "").slice(0, 80);
  const where: Prisma.SiteWhatnotClaimWhereInput = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ usernameKey: { contains: q.toLowerCase() } }, { orderKey: { contains: orderKeyOf(q) || "\u0000" } }] } : {}),
  };
  const [rows, grouped, approvedRows] = await Promise.all([
    db.siteWhatnotClaim.findMany({ where, orderBy: status === "PENDING" ? { submittedAt: "asc" } : { submittedAt: "desc" }, take: 300 }),
    db.siteWhatnotClaim.groupBy({ by: ["status"], _count: { _all: true }, _sum: { bits: true } }),
    db.siteWhatnotClaim.findMany({ where: { status: "APPROVED" }, select: { reviewedAt: true, bits: true } }),
  ]);
  const ids = [...new Set(rows.map((r) => r.customerId))];
  const people = ids.length
    ? await db.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, name: true, username: true, createdAt: true, frozenAt: true, closedAt: true } })
    : [];
  const who = new Map(people.map((p) => [p.id, p]));
  const count = (s: string) => grouped.find((g) => g.status === s)?._count._all ?? 0;
  const byMonth = new Map<string, number>();
  for (const r of approvedRows) if (r.reviewedAt) byMonth.set(monthOf(r.reviewedAt), (byMonth.get(monthOf(r.reviewedAt)) ?? 0) + 1);
  return {
    view: status ? v : "all",
    bitsPerClaim: WHATNOT_BONUS_BITS,
    on: whatnotBonusOn(),
    counts: {
      pending: count("PENDING"),
      approved: count("APPROVED"),
      denied: count("DENIED"),
      bitsGiven: grouped.find((g) => g.status === "APPROVED")?._sum.bits ?? 0,
      // Approved claims per month (Central), newest first: compare with Poke-Collect's Whatnot referral payouts.
      approvedByMonth: [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, n]) => ({ month, approved: n })),
    },
    claims: rows.map((r) => {
      const p = who.get(r.customerId);
      return {
        ...view(r),
        ipRegion: r.ipRegion,
        reviewedBy: r.reviewedBy,
        suggestion: r.suggestion
          ? { verdict: r.suggestion, reason: r.suggestionReason, notes: r.suggestionNotes, by: r.suggestedBy, at: r.suggestedAt?.toISOString() ?? null }
          : null,
        customer: p
          ? { id: p.id, email: p.email, name: p.name, username: p.username, joined: p.createdAt.toISOString(), frozen: !!p.frozenAt, closed: !!p.closedAt }
          : null,
      };
    }),
  };
}

export const SUGGESTIONS = ["APPROVE", "DENY", "HOLD", "PAY"] as const;
const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "") || null;

/**
 * The 3-hour pre-check's advice on a waiting claim (Trevor, Dec 6 2026: "I wanted the suggestions to show up in
 * cardbroker"). Only for PENDING claims; never changes status or credits anything. A newer suggestion replaces the old.
 */
export async function suggestClaim(db: PrismaClient, actor: string | null, input: { id?: unknown; verdict?: unknown; reason?: unknown; notes?: unknown }, now = new Date()) {
  const c = await claimOrThrow(db, input.id);
  const verdict = String(input.verdict ?? "").toUpperCase();
  if (!(SUGGESTIONS as readonly string[]).includes(verdict)) throw new WhatnotClaimError("Pick a suggestion: APPROVE, DENY, HOLD or PAY.", 400);
  const reason = clip(input.reason, 300);
  if (verdict === "DENY" && (!reason || reason.length < 3)) throw new WhatnotClaimError("A deny suggestion needs the reason to show the collector.", 400);
  const r = await db.siteWhatnotClaim.updateMany({
    where: { id: c.id, status: "PENDING" },
    data: { suggestion: verdict, suggestionReason: reason, suggestionNotes: clip(input.notes, 1000), suggestedBy: actor, suggestedAt: now },
  });
  if (r.count !== 1) throw new WhatnotClaimError("Only claims waiting for review can get a suggestion.", 409);
  return { id: c.id, suggestion: verdict };
}

async function claimOrThrow(db: PrismaClient | Prisma.TransactionClient, id: unknown) {
  if (typeof id !== "string" || !id || id.length > 64) throw new WhatnotClaimError("Choose a claim.", 400);
  const c = await db.siteWhatnotClaim.findUnique({ where: { id } });
  if (!c) throw new WhatnotClaimError("That claim doesn't exist.", 404);
  return c;
}

/** Approve: credits the bonus once (ledger key whatnot:<claim id>). A repeat approve returns the first result. */
export async function approveClaim(db: PrismaClient, actor: string | null, input: { id?: unknown }, now = new Date()) {
  const first = await claimOrThrow(db, input.id);
  if (first.status === "APPROVED") return { status: "APPROVED" as const, bits: first.bits, ledgerId: first.ledgerId, replay: true };
  if (first.status !== "PENDING") throw new WhatnotClaimError("Only claims waiting for review can be approved.", 409);
  const customer = await db.siteCustomer.findUnique({ where: { id: first.customerId }, select: { closedAt: true, frozenAt: true } });
  if (!customer || customer.closedAt) throw new WhatnotClaimError("This account is closed. Deny the claim instead.", 409);
  if (customer.frozenAt) throw new WhatnotClaimError("This account is frozen. Unfreeze it first, or deny the claim.", 409);
  return db.$transaction(async (tx) => {
    const locked = await tx.siteWhatnotClaim.updateMany({ where: { id: first.id, status: "PENDING" }, data: { status: "APPROVED", reviewedBy: actor, reviewedAt: now } });
    if (locked.count !== 1) {
      const again = await claimOrThrow(tx, first.id);
      if (again.status === "APPROVED") return { status: "APPROVED" as const, bits: again.bits, ledgerId: again.ledgerId, replay: true };
      throw new WhatnotClaimError("Someone else just reviewed this claim. Refresh.", 409);
    }
    const { entry } = await applyLedger(tx, {
      customerId: first.customerId,
      delta: first.bits,
      kind: "BONUS",
      idempotencyKey: "whatnot:" + first.id,
      ref: LEDGER_REF,
      note: `Whatnot Welcome Bonus (@${first.username})`,
    });
    await tx.siteWhatnotClaim.update({ where: { id: first.id }, data: { ledgerId: entry.id } });
    await addNotice(tx, first.customerId, {
      kind: "promo",
      title: "Whatnot Welcome Bonus Approved",
      body: `+${first.bits.toLocaleString("en-US")} Bonus Cardbits were added to your balance.`,
      href: "/whatnot-bonus",
      dedupeKey: `whatnot:${first.id}:approved`,
    });
    return { status: "APPROVED" as const, bits: first.bits, ledgerId: entry.id, replay: false };
  });
}

/** Deny with a reason the collector sees. Approved claims can't be denied (use Adjust Balance to take a bonus back). */
export async function denyClaim(db: PrismaClient, actor: string | null, input: { id?: unknown; reason?: unknown }, now = new Date()) {
  const reason = String(input.reason ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (reason.length < 3) throw new WhatnotClaimError("Enter a reason. The collector sees it.", 400);
  const c = await claimOrThrow(db, input.id);
  if (c.status === "APPROVED") throw new WhatnotClaimError("This claim was already approved. Use Adjust Balance on the customer page to take the bonus back.", 409);
  if (c.status === "DENIED") return { status: "DENIED" as const, replay: true };
  const done = await db.siteWhatnotClaim.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: "DENIED", denyReason: reason, reviewedBy: actor, reviewedAt: now } });
  if (done.count !== 1) throw new WhatnotClaimError("Someone else just reviewed this claim. Refresh.", 409);
  const again = c.attempts < MAX_ATTEMPTS;
  await addNotice(db, c.customerId, {
    kind: "promo",
    title: "Whatnot Welcome Bonus: Not Approved",
    body: `${reason}${again ? " You can fix your claim and send it again." : ""}`,
    href: "/whatnot-bonus",
    dedupeKey: `whatnot:${c.id}:denied:${c.attempts}`,
  });
  return { status: "DENIED" as const, replay: false };
}
