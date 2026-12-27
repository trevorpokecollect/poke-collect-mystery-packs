// Invite first, username after (Trevor, Dec 26 2026: "if anything lets you type a username before clicking the whatnot link,
// that's the problem"). About 2 in 5 people typed a name in the Daily Giveaway without ever tapping the invite. The two places
// that take a Whatnot username now wait for the tap: the Daily Giveaway's Whatnot step, as one big "Join Whatnot, Get $25"
// button, and the claim form on /whatnot-bonus.
// Who gets it: SITE_WHATNOT_STEP (buyer-offers.ts), staff only until it is turned on. What counts doesn't change: the state,
// the 18+ box and a username are still required (giveaway/entries.server.ts), and a name is never looked up.
import type { PrismaClient } from "@prisma/client";
import { SITE_GIVEAWAY_SHOP } from "../../giveaway/site-rates.server";
import { VISITOR_COOKIE } from "../analytics/track.server";
import { cookieValue } from "../core/auth.server";
import { isTestEmail } from "../core/test-accounts.server";
import { hasOffer } from "./buyer-offers";

/** The place its taps are recorded under (SiteOutboundClick), apart from the other invite links on the same page. */
export const WHATNOT_STEP_PLACE = "giveaway-whatnot-step";
const REMEMBER_MS = 30 * 86_400_000;

type Customer = { id: string; email: string } | null | undefined;
type Db = Pick<PrismaClient, "siteOutboundClick">;
type ClaimDb = Pick<PrismaClient, "siteOutboundClick" | "cardbitGiveawayPerson">;
type View = { signedIn: boolean; whatnotDone: boolean; whatnotNameNeeded: boolean };
export type WhatnotStep = { opened: boolean; preview?: true };

/** This account, or this browser before it signed in, tapped an invite link on any page in the last 30 days. */
export async function openedInvite(db: Db, customerId: string, request?: Request, now = Date.now()) {
  const visitorId = request ? cookieValue(request, VISITOR_COOKIE) : null;
  const tap = await db.siteOutboundClick.findFirst({
    where: { dest: "whatnot-invite", createdAt: { gte: new Date(now - REMEMBER_MS) }, OR: [{ customerId }, ...(visitorId ? [{ visitorId, customerId: null }] : [])] },
    select: { id: true },
  });
  return !!tap;
}

/** The Daily Giveaway. null = the step as everyone else sees it. `opened` brings the box back after a reload or on another device. */
export async function whatnotStep(db: Db, customer: Customer, view: View, opts: { request?: Request; env?: NodeJS.ProcessEnv } = {}): Promise<WhatnotStep | null> {
  if (!customer || view.whatnotDone || !view.whatnotNameNeeded || !hasOffer("whatnot-step", customer, opts.env)) return null;
  return { opened: await openedInvite(db, customer.id, opts.request) };
}

/**
 * /whatnot-bonus: this account is already past the invite, on any device. It finished the Daily Giveaway's Whatnot step (taps
 * were not recorded before Dec 21 2026), or opened Poke-Collect's Whatnot Shop from Cardbit in the last 30 days.
 */
async function pastInvite(db: ClaimDb, customerId: string, now = Date.now()) {
  const [person, shopTap] = await Promise.all([
    db.cardbitGiveawayPerson.findUnique({ where: { shop_customerId: { shop: SITE_GIVEAWAY_SHOP, customerId } }, select: { whatnotAt: true } }),
    db.siteOutboundClick.findFirst({ where: { customerId, dest: "whatnot-shop", createdAt: { gte: new Date(now - REMEMBER_MS) } }, select: { id: true } }),
  ]);
  return !!person?.whatnotAt || !!shopTap;
}

/** /whatnot-bonus: whether the claim form waits for the tap. Never for a claim that was sent before, and a failed lookup shows it. */
export async function claimWaits(db: ClaimDb, customer: NonNullable<Customer>, request: Request, env: NodeJS.ProcessEnv = process.env) {
  if (!hasOffer("whatnot-step", customer, env)) return false;
  const ready = await Promise.all([openedInvite(db, customer.id, request), pastInvite(db, customer.id)]).catch(() => [true]);
  return !ready.includes(true);
}
/** ?whatnot=preview on /whatnot-bonus, for staff. */
export const claimPreview = (customer: NonNullable<Customer>, request: Request, env: NodeJS.ProcessEnv = process.env) =>
  new URL(request.url).searchParams.get("whatnot") === "preview" && isTestEmail(customer.email, env) && hasOffer("whatnot-step", customer, env);

/** Staff finished the step long ago, so /new-buyer-offers opens the window as a new account sees it. It only changes what is
 *  drawn: the button in it saves nothing. */
export function whatnotStepPreview<T extends View>(view: T, customer: Customer, env: NodeJS.ProcessEnv = process.env): (T & { whatnotStep: WhatnotStep }) | null {
  if (!customer || !view.whatnotNameNeeded || !isTestEmail(customer.email, env) || !hasOffer("whatnot-step", customer, env)) return null;
  return { ...view, subscribed: true, whatnotDone: false, entered: false, claimed: [], byKind: {}, total: 0, whatnotStep: { opened: false, preview: true } };
}
