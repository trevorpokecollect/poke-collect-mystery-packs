// A code from an email that sets the size of a first top-up (Trevor, Dec 24 2026, tonight's Poke-Collect email: "Yes include the
// bonus and put it in the title as well"): +50% on the first Cardbits purchase, up to 2,500 Bonus Cardbits, until midnight CT.
//
// The link (?promo=POKE50 on any page) or the Promo Code box saves the code on the account (claimFirstCode in
// first-topup.server.ts), for accounts that never bought Cardbits. From then on it is the First Top-Up Bonus at another size, like
// the One-Hour Bonus (hour-offer.server.ts): the same ledger key, so an account, card or device gets one of them once and a refund
// takes it back. It takes the place of the +20% and adds to a Top-Up Bonus event. It never adds to the One-Hour Bonus (the larger
// one, or the one that lasts longer, counts) or to Double Cardbits (which comes first while it runs).
// A checkout that started before the end still gets it, however long the payment takes.
//
// Switch: the code's row in Card Broker > Marketing, so it starts, ends or stops without a site restart. PERCENT, value = %, max
// bonus = cap, first top-up only, start and end required. No row, row off, or outside its dates = the normal bonus. A code has to be
// in FIRST_CODES before its row exists: any other code's bonus is added on top of everything else.
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
export const FIRST_CODES: readonly string[] = ["POKE50"];
const REFRESH_MS = 30_000;
const keyOf = (customerId: string) => `first-code:${customerId}`;

export type FirstCode = { code: string; pct: number; capBits: number; startsAt: Date; endsAt: Date };
let cached: { at: number; codes: FirstCode[] } = { at: 0, codes: [] };

/** The one of FIRST_CODES that was typed or linked, else null. */
export const asFirstCode = (raw: unknown) => {
  const code = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
  return FIRST_CODES.includes(code) ? code : null;
};

/** The codes whose rows are switched on and complete, whatever the time. `fresh` = read them now (money path). */
export async function firstCodes(db: Db, opts: { fresh?: boolean; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  if (!opts.fresh && now - cached.at < REFRESH_MS && now >= cached.at) return cached.codes;
  const rows = await db.sitePromoCode.findMany({ where: { code: { in: [...FIRST_CODES] }, active: true, kind: "PERCENT", firstTopupOnly: true } });
  const codes = rows.flatMap((r) => (r.maxBonusBits && r.startsAt && r.endsAt ? [{ code: r.code, pct: r.value, capBits: r.maxBonusBits, startsAt: r.startsAt, endsAt: r.endsAt }] : []));
  cached = { at: now, codes };
  return codes;
}

export const codeRunning = (c: FirstCode, at = new Date()) => at >= c.startsAt && at < c.endsAt;

/** Saves the code on the account. The caller has checked that it runs and that the account never bought Cardbits. */
export const saveFirstCode = (db: Db, customerId: string, code: string) =>
  db.appValue.upsert({ where: { key: keyOf(customerId) }, create: { key: keyOf(customerId), value: code }, update: { value: code } });

/** The bonus this account's saved code gives while it runs, else null. `now` is when the checkout started on the money path. */
export async function firstCodeOffer(db: Db, customerId: string, now = new Date(), opts: { fresh?: boolean } = {}) {
  const running = (await firstCodes(db, opts)).filter((c) => codeRunning(c, now));
  if (!running.length) return null;
  const saved = await db.appValue.findUnique({ where: { key: keyOf(customerId) } });
  const c = saved && running.find((x) => x.code === saved.value);
  return c ? { pct: c.pct, capBits: c.capBits, endsAt: c.endsAt.toISOString() } : null;
}

const endsText = (d: Date) => {
  const at = new Date(d.getTime() - 1), day = at.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Chicago" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return time === "12:00 AM" ? `the end of ${day}, Central Time` : `${day} at ${time} Central Time`;
};

/** Last known running code, for page copy (How It Works, Policies, Ask Latch). The copy never names the code. */
export const firstCodeLive = (at = new Date()) => cached.codes.find((c) => codeRunning(c, at)) ?? null;

/** Copy between <!--first-code:start--> and <!--first-code:end--> shows only while a code runs. */
export function withFirstCodeCopy(html: string, c = firstCodeLive()) {
  if (!c) return html.replace(/<!--first-code:start-->[\s\S]*?<!--first-code:end-->/g, "");
  return html.replace(/<!--first-code:(?:start|end)-->/g, "").replaceAll("[CODE_PCT]", String(c.pct)).replaceAll("[CODE_CAP]", c.capBits.toLocaleString("en-US")).replaceAll("[CODE_ENDS]", endsText(c.endsAt));
}

export const firstCodeFact = (c = firstCodeLive()) =>
  c
    ? [`- First top-up code from an email (limited time, ends ${endsText(c.endsAt)}): some emails carry a link or promo code that gives accounts that never bought Cardbits +${c.pct}% bonus Cardbits on their first Cardbits purchase, up to ${c.capBits.toLocaleString("en-US")}, instead of the +20% First Top-Up Bonus. Opening the link and signing in saves it on the account; the code can also be typed in the Promo Code box. A Top-Up Bonus event adds to it. It doesn't add to the One-Hour Bonus or Double Cardbits. Once per person. Don't give out the code: it is in the email.`]
    : [];

/** For tests only. */
export const _resetFirstCodes = () => { cached = { at: 0, codes: [] }; };
