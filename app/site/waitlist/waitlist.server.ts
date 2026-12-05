// Coming-soon waitlist for cardbit.com (Trevor, Nov 25 2026).
//
// Everyone who joins is a Founding Collector: a badge, plus 1,000 Cardbits (400 for email, 600 for a
// phone number that confirms) that UNLOCK WITH THE FIRST TOP-UP on a Cardbit account using the same
// email (Trevor's decision card, Nov 25 1:57 PM CT). The founding bonus replaces the regular Welcome
// Rewards (200 email + 300 text) for these people: whatever Welcome Rewards already paid is subtracted,
// so a Founding Collector gets 1,000 in total, never 1,500.
//
// Abuse limits: one bonus per normalized email (Gmail dots and +tags removed), one per phone number,
// disposable email domains refused, a per-IP signup cap, a honeypot field, and nothing is paid until a
// processor-confirmed payment. A refund or chargeback of the unlocking top-up takes the bonus back.
import type { Prisma, PrismaClient, SiteTopup } from "@prisma/client";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { usPhone } from "../promos/promos.server";

type Tx = Prisma.TransactionClient;

export const FOUNDING = { email: 400, sms: 600 } as const;
export const FOUNDING_TOTAL = FOUNDING.email + FOUNDING.sms;
export const FOUNDING_TAG = "founding-collector";
export const WAITLIST_TERMS = "waitlist-2026-11-25";
const WELCOME_PAID = { email: 200, sms: 300 } as const; // promos.server WELCOME; kept here so the math is visible
const IP_HOURLY_CAP = 5;

export const waitlistOn = (env: NodeJS.ProcessEnv = process.env) => env.CARDBIT_WAITLIST === "on";
/** Early top-ups (Trevor, Dec 3 2026): while coming-soon mode is on, CARDBIT_EARLY_TOPUP=on lets signed-in collectors
 *  buy Cardbits at /early so they can rip the moment packs open. Packs, the store and every other API stay gated. */
export const earlyTopupOn = (env: NodeJS.ProcessEnv = process.env) => waitlistOn(env) && env.CARDBIT_EARLY_TOPUP === "on";

export class WaitlistError extends Error {
  constructor(message: string, readonly status = 400, readonly code = "invalid") {
    super(message);
  }
}

// Throwaway inbox providers. Short on purpose: the per-IP cap and the first-top-up unlock do the heavy lifting.
const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "grr.la", "10minutemail.com",
  "10minutemail.net", "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net", "tempmailo.com",
  "throwawaymail.com", "yopmail.com", "yopmail.net", "getnada.com", "nada.email", "dispostable.com",
  "maildrop.cc", "mailnesia.com", "trashmail.com", "trashmail.de", "fakeinbox.com", "mintemail.com",
  "mohmal.com", "emailondeck.com", "spamgourmet.com", "mailcatch.com", "inboxkitten.com", "burnermail.io",
  "tmail.ws", "tmpmail.org", "tmpmail.net", "moakt.com", "mail.tm", "mail.gw", "discard.email",
  "spambox.us", "fakemail.net", "luxusmail.org", "1secmail.com", "1secmail.org", "1secmail.net",
  "emltmp.com", "minuteinbox.com", "byom.de", "trash-mail.com", "dropmail.me", "33mail.com",
]);

/** Lowercased address and its duplicate-check key (Gmail ignores dots; +tags are removed everywhere). */
export function emailKeyOf(input: unknown): { email: string; key: string; domain: string } | null {
  const email = String(input ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email)) return null;
  const at = email.lastIndexOf("@");
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  local = local.split("+")[0];
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  if (!local) return null;
  return { email, key: `${local}@${domain}`, domain };
}

export const isDisposable = (domain: string) =>
  DISPOSABLE.has(domain) || [...DISPOSABLE].some((d) => domain.endsWith("." + d));

export type JoinInput = {
  email?: unknown;
  phone?: unknown;
  emailConsent?: unknown;
  smsConsent?: unknown;
  /** Honeypot: a hidden field people never fill in. */
  company?: unknown;
  source?: unknown;
};
export type JoinCtx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type JoinResult = { status: "joined" | "updated" | "already"; phoneSaved: boolean; phoneTaken?: boolean };

function cleanSource(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, string> = {};
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "referrer", "fbclid", "ttclid", "gclid", "landing"]) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 200);
  }
  return Object.keys(out).length ? out : null;
}

/** Short source label for the Card Broker Waitlist tab: UTM first (utm_content names the ad, e.g. Meta's {{ad.name}}), then ad click IDs, then the referring site. */
export function sourceLabel(src: Record<string, string>): string | null {
  if (src.utm_source) return [src.utm_source, src.utm_medium, src.utm_campaign, src.utm_content].filter(Boolean).join(" / ");
  if (src.fbclid) return "meta (click id)";
  if (src.gclid) return "google ads (click id)";
  if (src.ttclid) return "tiktok (click id)";
  if (src.ref) return src.ref;
  const r = src.referrer;
  if (!r) return null;
  if (/com\.google\.android\.gm|mail\.google\.com/.test(r)) return "gmail";
  try { return new URL(r).hostname.replace(/^www\./, ""); } catch { return r.slice(0, 60); }
}

/** Add someone to the waitlist, or add a phone number to their existing spot. */
export async function joinWaitlist(db: PrismaClient, input: JoinInput, ctx: JoinCtx = {}): Promise<JoinResult> {
  const now = ctx.now ?? new Date();
  // Bots fill every field; answer like a success so they learn nothing.
  if (typeof input.company === "string" && input.company.trim()) return { status: "joined", phoneSaved: false };
  const parsed = emailKeyOf(input.email);
  if (!parsed) throw new WaitlistError("Enter a Valid Email Address.");
  if (isDisposable(parsed.domain)) throw new WaitlistError("Please Use a Permanent Email Address.");
  if (input.emailConsent !== true) throw new WaitlistError("Check the Box to Join the List and Get Cardbit Emails.");
  const wantsPhone = String(input.phone ?? "").trim() !== "";
  const phone = wantsPhone ? usPhone(input.phone) : null;
  if (wantsPhone && !phone) throw new WaitlistError("Enter a 10-Digit US Mobile Number, or Leave It Blank.");
  if (phone && input.smsConsent !== true) throw new WaitlistError("Check the Text Alerts Box to Add Your Phone Number.");

  if (ctx.ip) {
    const recent = await db.siteWaitlist.count({ where: { ip: ctx.ip, createdAt: { gte: new Date(now.getTime() - 3600_000) } } });
    if (recent >= IP_HOURLY_CAP) throw new WaitlistError("Too Many Signups From This Network. Try Again in an Hour.", 429, "rate_limited");
  }

  const existing = await db.siteWaitlist.findUnique({ where: { emailKey: parsed.key } });
  const phoneOwner = phone ? await db.siteWaitlist.findUnique({ where: { phone } }) : null;
  const phoneTaken = !!phoneOwner && phoneOwner.emailKey !== parsed.key;
  const usePhone = phone && !phoneTaken ? phone : null;

  if (existing) {
    if (usePhone && existing.phone !== usePhone && !existing.smsBonusAt) {
      await db.siteWaitlist.update({ where: { id: existing.id }, data: { phone: usePhone, smsConsentAt: now, syncedAt: null, smsSyncedAt: null } });
      return { status: "updated", phoneSaved: true };
    }
    return { status: "already", phoneSaved: !!existing.phone, ...(phoneTaken ? { phoneTaken } : {}) };
  }
  try {
    await db.siteWaitlist.create({
      data: {
        emailKey: parsed.key,
        email: parsed.email,
        phone: usePhone,
        smsConsentAt: usePhone ? now : null,
        emailConsentAt: now,
        termsVersion: WAITLIST_TERMS,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent?.slice(0, 300) ?? null,
        source: cleanSource(input.source) ?? undefined,
      },
    });
  } catch (e) {
    // Two taps at once: the second one finds the first row.
    if ((e as { code?: string }).code === "P2002") return { status: "already", phoneSaved: !!usePhone };
    throw e;
  }
  return { status: "joined", phoneSaved: !!usePhone, ...(phoneTaken ? { phoneTaken } : {}) };
}

/** The waitlist spot that belongs to this account's email, if any. */
export async function foundingRow(db: PrismaClient | Tx, email: string) {
  const parsed = emailKeyOf(email);
  return parsed ? db.siteWaitlist.findUnique({ where: { emailKey: parsed.key } }) : null;
}

/**
 * For the account pages, the header notice and Buy Cardbits: badge + bonus status. `locked` is what the first top-up
 * will add right now (Dec 4 2026, launch confusion: founders saw 200/300 signup rewards land and thought that was the
 * founding bonus). Signup rewards already paid count toward the 1,000, exactly as settleFounding pays it.
 */
export async function foundingView(db: PrismaClient | Tx, customer: { id: string; email: string }) {
  const row = await foundingRow(db, customer.email);
  if (!row || (row.customerId && row.customerId !== customer.id)) return null;
  const [toppedUp, m] = await Promise.all([
    db.siteTopup.findFirst({ where: { customerId: customer.id, status: "CREDITED" }, select: { id: true } }),
    db.siteMarketing.findUnique({ where: { customerId: customer.id } }),
  ]);
  const phoneOnList = !!(row.phone && row.smsConsentAt);
  const phoneCounts = phoneOnList || !!(m?.smsPhone && m.smsConfirmedAt);
  const welcome = await db.siteLedger.findMany({
    where: { idempotencyKey: { in: [`welcome:email:${customer.id}`, `welcome:sms:${customer.id}`] } },
    select: { idempotencyKey: true, delta: true },
  });
  const paid = (ch: "email" | "sms") => {
    const r = welcome.find((w) => w.idempotencyKey === `welcome:${ch}:${customer.id}`);
    return r ? Math.min(r.delta, WELCOME_PAID[ch]) : 0;
  };
  const lockedEmail = row.emailBonusAt ? 0 : Math.max(0, FOUNDING.email - paid("email"));
  const lockedSms = row.smsBonusAt || !phoneCounts ? 0 : Math.max(0, FOUNDING.sms - paid("sms"));
  // The most this account can reach: 400 + 600 with a waitlist phone, else 400 + the regular 300 text reward.
  const target = FOUNDING.email + (phoneCounts ? FOUNDING.sms : WELCOME_PAID.sms);
  const locked = toppedUp ? 0 : lockedEmail + lockedSms;
  return {
    badge: "Founding Collector",
    bonus: FOUNDING_TOTAL,
    amounts: FOUNDING,
    emailCredited: !!row.emailBonusAt,
    smsCredited: !!row.smsBonusAt,
    unlocksWith: "first-topup" as const,
    toppedUp: !!toppedUp,
    phoneOnList,
    locked,
    target,
    // Signup rewards already in the balance that count toward the founding total.
    have: toppedUp ? target : paid("email") + paid("sms"),
  };
}

async function welcomePaid(tx: Tx, customerId: string, channel: "email" | "sms") {
  const row = await tx.siteLedger.findUnique({ where: { idempotencyKey: `welcome:${channel}:${customerId}` } });
  return row ? Math.min(row.delta, WELCOME_PAID[channel]) : 0;
}

/**
 * Pay whatever founding bonus is now due. Call inside the transaction that credits a top-up, and after a
 * phone number confirms. Needs: a waitlist spot for this email, not claimed by another account, an open
 * account, and at least one credited (processor-confirmed) top-up. Idempotent.
 */
export async function settleFounding(tx: Tx, customerId: string, opts: { topupId?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  // One settle per account at a time (the top-up webhook and the backfill clock can both get here).
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`site-founding:${customerId}`}, 0))::text`;
  const customer = await tx.siteCustomer.findUnique({ where: { id: customerId } });
  if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") return { credited: 0 };
  const row = await foundingRow(tx, customer.email);
  if (!row || (row.customerId && row.customerId !== customerId)) return { credited: 0 };
  if (!row.customerId) {
    const claimed = await tx.siteWaitlist.updateMany({ where: { id: row.id, customerId: null }, data: { customerId, claimedAt: now } });
    if (!claimed.count) return { credited: 0 };
  }
  if (!customer.tags.includes(FOUNDING_TAG))
    await tx.siteCustomer.update({ where: { id: customerId }, data: { tags: { push: FOUNDING_TAG } } });

  const topup = opts.topupId
    ? await tx.siteTopup.findUnique({ where: { id: opts.topupId } })
    : await tx.siteTopup.findFirst({ where: { customerId, status: "CREDITED" }, orderBy: { createdAt: "asc" } });
  if (!topup || topup.customerId !== customerId || topup.status !== "CREDITED") return { credited: 0 };

  let credited = 0;
  if (!row.emailBonusAt) {
    const amount = FOUNDING.email - (await welcomePaid(tx, customerId, "email"));
    if (amount > 0) {
      const { replay } = await applyLedger(tx, {
        customerId, delta: amount, kind: "BONUS", idempotencyKey: `founding:email:${row.id}`, ref: topup.id,
        note: "Founding Collector Bonus: Email",
      });
      if (!replay) credited += amount;
    }
    await tx.siteWaitlist.update({ where: { id: row.id }, data: { emailBonusAt: now } });
  }
  const m = await tx.siteMarketing.findUnique({ where: { customerId } });
  const smsConfirmed = !!m?.smsPhone && !!m.smsConfirmedAt;
  // Trevor, Dec 3 2026: texting isn't live by launch, so a phone given with text consent on the waitlist
  // earns the founding text bonus without confirming. A confirmed number still counts too.
  const phone = smsConfirmed ? m!.smsPhone! : row.phone && row.smsConsentAt ? row.phone : null;
  if (!row.smsBonusAt && phone) {
    // One founding text bonus per phone number, whichever account claims it first.
    const usedElsewhere = await tx.siteLedger.findUnique({ where: { idempotencyKey: `founding:sms-phone:${phone}` } });
    if (!usedElsewhere || usedElsewhere.customerId === customerId) {
      const amount = FOUNDING.sms - (await welcomePaid(tx, customerId, "sms"));
      if (amount > 0) {
        const { replay } = await applyLedger(tx, {
          customerId, delta: amount, kind: "BONUS", idempotencyKey: `founding:sms-phone:${phone}`, ref: topup.id,
          note: "Founding Collector Bonus: Text Alerts",
        });
        if (!replay) credited += amount;
      }
    }
    await tx.siteWaitlist.update({ where: { id: row.id }, data: { smsBonusAt: now } });
  }
  return { credited };
}

/**
 * Pays founding bonuses now due to accounts that already have a credited top-up: anything missed, and the
 * text bonus for waitlist phones after the Dec 3 2026 rule change (no confirmation needed). Idempotent.
 */
export async function backfillFounding(db: PrismaClient) {
  const rows = await db.$queryRaw<{ customerId: string }[]>`
    SELECT w."customerId" FROM "SiteWaitlist" w
    WHERE w."customerId" IS NOT NULL
      AND (w."emailBonusAt" IS NULL OR (w."smsBonusAt" IS NULL AND w.phone IS NOT NULL AND w."smsConsentAt" IS NOT NULL))
      AND EXISTS (SELECT 1 FROM "SiteTopup" t WHERE t."customerId" = w."customerId" AND t.status = 'CREDITED')
    LIMIT 500`;
  let credited = 0;
  let accounts = 0;
  for (const r of rows) {
    try {
      const out = await db.$transaction((tx) => settleFounding(tx, r.customerId));
      if (out.credited) { credited += out.credited; accounts++; }
    } catch (e) {
      console.error("[founding] backfill failed", r.customerId, e);
    }
  }
  if (credited) console.log(`[founding] backfill credited ${credited} Cardbits to ${accounts} accounts`);
  return { credited, accounts };
}

let foundingTimer: ReturnType<typeof setInterval> | null = null;
/** Production only: 2 minutes after boot, then every 10 minutes. SITE_FOUNDING_BACKFILL=off disables it. */
export function startFoundingBackfillClock(db: PrismaClient) {
  if (foundingTimer || process.env.NODE_ENV !== "production" || process.env.SITE_FOUNDING_BACKFILL === "off") return;
  const tick = () => backfillFounding(db).catch((e) => console.error("[founding] backfill run failed", e));
  setTimeout(tick, 2 * 60_000).unref?.();
  foundingTimer = setInterval(tick, 10 * 60_000);
  foundingTimer.unref?.();
}

/**
 * New account whose email is on the waitlist: claim the spot, add the badge tag, and carry the waitlist
 * consent into SiteMarketing (email opt-in, plus the phone as a pending text request with smsSource
 * "waitlist"). The text bonus still waits for the number to confirm (confirmSms); nothing is credited here.
 * Never throws: sign-in must not fail because of the waitlist.
 */
export async function adoptWaitlist(db: PrismaClient, customer: { id: string; email: string }, now = new Date()) {
  try {
    const row = await foundingRow(db, customer.email);
    if (!row || (row.customerId && row.customerId !== customer.id)) return false;
    await db.$transaction(async (tx) => {
      await tx.siteWaitlist.updateMany({ where: { id: row.id, customerId: null }, data: { customerId: customer.id, claimedAt: now } });
      const c = await tx.siteCustomer.findUnique({ where: { id: customer.id } });
      if (c && !c.tags.includes(FOUNDING_TAG)) await tx.siteCustomer.update({ where: { id: c.id }, data: { tags: { push: FOUNDING_TAG } } });
      const m = await tx.siteMarketing.findUnique({ where: { customerId: customer.id } });
      const phoneFree = row.phone ? !(await tx.siteMarketing.findUnique({ where: { smsPhone: row.phone } })) : false;
      const data = {
        ...(!m?.emailOptInAt && !m?.emailOptOutAt ? { emailOptInAt: row.emailConsentAt, emailSource: "waitlist" } : {}),
        ...(row.phone && row.smsConsentAt && phoneFree && !m?.smsPhone ? { smsPhone: row.phone, smsRequestedAt: row.smsConsentAt, smsSource: "waitlist" } : {}),
      };
      if (!Object.keys(data).length) return;
      await tx.siteMarketing.upsert({
        where: { customerId: customer.id },
        create: { customerId: customer.id, ...data, termsVersion: WAITLIST_TERMS, syncedAt: null },
        update: { ...data, syncedAt: null },
      });
    });
    return true;
  } catch (e) {
    console.error("[site-waitlist] adopt failed", (e as Error).message);
    return false;
  }
}

/** A refunded or charged-back top-up takes back the founding bonus it unlocked (up to the balance). */
export async function clawFounding(tx: Tx, t: Pick<SiteTopup, "id" | "customerId">, kind: "REFUND" | "CHARGEBACK") {
  const paid = await tx.siteLedger.findMany({ where: { customerId: t.customerId, ref: t.id, kind: "BONUS", idempotencyKey: { startsWith: "founding:" } } });
  let taken = 0;
  for (const p of paid) {
    const key = `founding-claw:${p.id}`;
    if (await tx.siteLedger.findUnique({ where: { idempotencyKey: key } })) continue;
    const take = Math.min(p.delta, await balanceOf(tx, t.customerId));
    if (take <= 0) continue;
    await applyLedger(tx, { customerId: t.customerId, delta: -take, kind, idempotencyKey: key, ref: t.id, note: "Founding Collector Bonus Removed (Payment Reversed)" });
    taken += take;
  }
  return taken;
}

/** Signups for staff (Card Broker / internal checks). */
export async function waitlistStats(db: PrismaClient) {
  const [total, withPhone, claimed] = await Promise.all([
    db.siteWaitlist.count(),
    db.siteWaitlist.count({ where: { phone: { not: null } } }),
    db.siteWaitlist.count({ where: { customerId: { not: null } } }),
  ]);
  return { total, withPhone, claimed };
}

/** Card Broker Waitlist tab: live totals plus a newest-first signup list (search by email or phone). */
export async function waitlistList(db: PrismaClient, o: { q?: string; phone?: "yes" | "no"; offset?: number; limit?: number } = {}) {
  const limit = Math.min(Math.max(o.limit || 50, 1), 200);
  const offset = Math.max(o.offset || 0, 0);
  const now = Date.now();
  const q = (o.q || "").trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const where: Prisma.SiteWaitlistWhereInput = {
    ...(o.phone === "yes" ? { phone: { not: null } } : o.phone === "no" ? { phone: null } : {}),
    ...(q ? { OR: [{ email: { contains: q } }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] } : {}),
  };
  const [stats, last24h, lastHour, matched, rows] = await Promise.all([
    waitlistStats(db),
    db.siteWaitlist.count({ where: { createdAt: { gte: new Date(now - 24 * 3600_000) } } }),
    db.siteWaitlist.count({ where: { createdAt: { gte: new Date(now - 3600_000) } } }),
    db.siteWaitlist.count({ where }),
    db.siteWaitlist.findMany({ where, orderBy: { createdAt: "desc" }, skip: offset, take: limit }),
  ]);
  return {
    stats: { ...stats, emailOnly: stats.total - stats.withPhone, last24h, lastHour, emailSynced: await db.siteWaitlist.count({ where: { syncedAt: { not: null } } }) },
    matched,
    signups: rows.map((r) => {
      const src = r.source && typeof r.source === "object" ? (r.source as Record<string, string>) : {};
      return {
        email: r.email,
        phone: r.phone,
        textConsent: !!r.smsConsentAt,
        claimed: !!r.customerId,
        source: sourceLabel(src),
        createdAt: r.createdAt.toISOString(),
      };
    }),
    next: offset + rows.length < matched ? offset + rows.length : null,
  };
}
