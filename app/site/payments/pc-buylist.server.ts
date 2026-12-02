// Cardbits payouts from Poke-Collect's buylist (Trevor, Dec 2 2026): a seller on poke-collect.com can take some or all
// of a buylist payout as Cardbits, at Poke-Collect's store-credit rate. Poke-Collect's Card Broker calls
// /internal/pc-buylist (its own pairing secret, PC_BUYLIST_SECRET) for two things only:
//   account: may this email receive Cardbits? (account exists, 18+ confirmed, open, not demo, state allowed)
//   credit:  add the Cardbits once, keyed by the buylist payout, as a BUYLIST ledger row (paid, promo and buyback
//            Cardbits stay separate). Poke-Collect then owes Cardbit LLC the cash value (Card Broker invoice).
// This is the only call between the two stores for buylist payouts. It never reads or writes Poke-Collect.
import { createHash, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { postLedger } from "../core/ledger.server";
import { siteAgeConfirmed } from "../core/age.server";
import { EXCLUDED_STATES, US_STATES } from "../region.server";

/** The most one buylist payout can add: $25,000 (2,500,000 Cardbits). A bigger number is a bug on the caller's side. */
export const MAX_BUYLIST_CARDBITS = 2_500_000;

export class PcBuylistError extends Error {
  constructor(public code: "no_account" | "closed" | "frozen" | "age" | "demo" | "excluded_state" | "bad_request", message: string) {
    super(message);
  }
}

export function pcBuylistAuthorized(request: Request, env: NodeJS.ProcessEnv = process.env) {
  const key = env.PC_BUYLIST_SECRET;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  return (
    env.CARDBIT_SITE === "on" &&
    !!key &&
    key.length >= 32 &&
    request.headers.get("x-poke-collect") === "buylist" &&
    timingSafeEqual(hash(request.headers.get("authorization") || ""), hash("Bearer " + key))
  );
}

const cleanEmail = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().slice(0, 190) : "");
const cleanState = (v: unknown) => (typeof v === "string" ? v.trim().toUpperCase().slice(0, 2) : "");

/** Customer-safe wording Poke-Collect shows next to the Cardbits option. */
const MESSAGES: Record<PcBuylistError["code"], string> = {
  no_account: "We couldn't find a Cardbit account with that email. Sign up at cardbit.com first, or choose another payout.",
  closed: "That Cardbit account can't receive Cardbits. Choose another payout.",
  frozen: "That Cardbit account can't receive Cardbits right now. Choose another payout.",
  age: "Cardbits payouts are for Cardbit members 18 and older who have confirmed their age at cardbit.com.",
  demo: "That Cardbit account can't receive Cardbits. Choose another payout.",
  excluded_state: "Cardbits payouts aren't available in your state. Choose PayPal or store credit.",
  bad_request: "Enter the email for your Cardbit account.",
};

/** Throws PcBuylistError when the email can't receive Cardbits. The state is the seller's address state. */
export async function eligibleCustomer(db: PrismaClient, emailRaw: unknown, stateRaw: unknown) {
  const email = cleanEmail(emailRaw);
  const state = cleanState(stateRaw);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PcBuylistError("bad_request", MESSAGES.bad_request);
  if (state && (!US_STATES.has(state) || (EXCLUDED_STATES as readonly string[]).includes(state))) throw new PcBuylistError("excluded_state", MESSAGES.excluded_state);
  const c = await db.siteCustomer.findUnique({ where: { email } });
  if (!c) throw new PcBuylistError("no_account", MESSAGES.no_account);
  if (c.closedAt) throw new PcBuylistError("closed", MESSAGES.closed);
  if (c.frozenAt) throw new PcBuylistError("frozen", MESSAGES.frozen);
  if (c.signupMethod === "demo") throw new PcBuylistError("demo", MESSAGES.demo);
  if (!(await siteAgeConfirmed(db, c.id))) throw new PcBuylistError("age", MESSAGES.age);
  return c;
}

export async function checkAccount(db: PrismaClient, b: Record<string, unknown>) {
  try {
    await eligibleCustomer(db, b.email, b.state);
    return { eligible: true as const, excludedStates: [...EXCLUDED_STATES] };
  } catch (e) {
    if (e instanceof PcBuylistError) return { eligible: false as const, reason: e.code, message: e.message, excludedStates: [...EXCLUDED_STATES] };
    throw e;
  }
}

/**
 * Adds a buylist payout's Cardbits exactly once. `key` is Poke-Collect's payout key (submission id + "cardbits"), so a
 * retry after a timeout returns the original row instead of paying twice. cents = the dollar value at the store-credit
 * rate; 100 Cardbits = $1, so Cardbits = cents.
 */
export async function creditPayout(db: PrismaClient, b: Record<string, unknown>) {
  const cents = Number(b.cents);
  const key = typeof b.key === "string" ? b.key.trim().slice(0, 120) : "";
  const reference = typeof b.reference === "string" ? b.reference.replace(/[^\w-]/g, "").slice(0, 40) : "";
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_BUYLIST_CARDBITS) throw new PcBuylistError("bad_request", "Cardbits must be a whole number above zero.");
  if (!/^[\w:-]{8,120}$/.test(key) || !reference) throw new PcBuylistError("bad_request", "A payout key and buylist reference are required.");
  const idempotencyKey = `pc-buylist:${key}`;
  // A replay is answered from the first row even if the account has since changed (it was eligible when paid).
  const prior = await db.siteLedger.findUnique({ where: { idempotencyKey } });
  if (prior) return { cardbits: prior.delta, balance: prior.balanceAfter, ledgerId: prior.id, replay: true };
  const c = await eligibleCustomer(db, b.email, b.state);
  const { entry, replay } = await postLedger(db, {
    customerId: c.id,
    delta: cents,
    kind: "BUYLIST",
    idempotencyKey,
    ref: `pc-buylist:${reference}`,
    note: `Poke-Collect Buylist ${reference}`,
  });
  return { cardbits: entry.delta, balance: entry.balanceAfter, ledgerId: entry.id, replay };
}

/** Card Broker invoice: Cardbits Poke-Collect's buylist paid out in [from, to), which Poke-Collect owes Cardbit LLC. */
export async function buylistCredits(db: PrismaClient, from: Date, to: Date) {
  const rows = await db.siteLedger.findMany({ where: { kind: "BUYLIST", createdAt: { gte: from, lt: to } }, orderBy: { createdAt: "asc" } });
  const emails = new Map((await db.siteCustomer.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.customerId))] } }, select: { id: true, email: true } })).map((c) => [c.id, c.email]));
  return rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), reference: (r.ref ?? "").replace(/^pc-buylist:/, ""), cardbits: r.delta, cents: r.delta, email: emails.get(r.customerId) ?? null }));
}
