// Unused Welcome Pack cards (Trevor, Dec 5 2026: "a lot of abandoned accounts with cards in them. How should we prevent
// holding those cards forever?"; 30 days approved). When an account has had no activity for SITE_WELCOME_EXPIRY_DAYS
// (default 30), the cards still held from its free Welcome Pack are sold back automatically at the Sell Back offer of
// that moment (normal BUYBACK ledger rows, note "Auto Sell Back"), so the copies return to stock and the member keeps
// the value as Cardbits. A reminder email goes out 7 days before.
// Dec 6 2026 (Trevor: "buyback the cards sooner to free up the low end cards", chose 7 days + reminder at day 5):
// Welcome Packs claimed from WELCOME_EXPIRY_CUTOFF on use 7 days (reminder 2 days before); earlier claims keep the
// 30 days they were promised (SITE_WELCOME_EXPIRY_LEGACY_DAYS). Paid cards are never touched (12-month rule applies).
// Activity = using the site while signed in (SiteVisit.lastSeenAt), signing in (SiteSession), any pack opening, or the member's own Cardbits
// activity (top-ups, packs, singles, Sell Backs, shipping, rewards, Pack Pass). SITE_WELCOME_EXPIRY=off stops it.
import { unlocked } from "./unlock.server";
import type { PrismaClient } from "@prisma/client";
import { buybackBonusFor } from "../play/pass-perks.server";
import { StoreError, lockKey, quoteSellBack, sellBackCopy } from "../store/store.server";
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { logWelcomeStats } from "./welcome-stats.server";
import { onceAcrossCopies } from "../core/lease.server";

const DAY = 864e5;
const ACTIVE_KINDS = ["TOPUP", "PACK", "SINGLE", "BUYBACK", "SHIPPING", "REWARD", "SUBSCRIPTION", "GIFT", "BUYLIST"];

/** Claims at or after this moment get the shorter window; earlier claims keep the legacy one. */
export const WELCOME_EXPIRY_CUTOFF = new Date("2026-12-06T17:00:00Z");

const dayEnv = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v != null && v !== "" && Number.isSafeInteger(n) && n >= 3 && n <= 365 ? n : fallback;
};

/** Days of inactivity before a Welcome Pack's cards are sold back, for a claim made at `claimedAt`. */
export function welcomeExpiryDays(env: NodeJS.ProcessEnv = process.env, claimedAt: Date = new Date()) {
  const override = env.SITE_WELCOME_EXPIRY_CUTOFF ? new Date(env.SITE_WELCOME_EXPIRY_CUTOFF) : null;
  const cutoff = override && !Number.isNaN(override.getTime()) ? override : WELCOME_EXPIRY_CUTOFF;
  return claimedAt < cutoff ? dayEnv(env.SITE_WELCOME_EXPIRY_LEGACY_DAYS, 30) : dayEnv(env.SITE_WELCOME_EXPIRY_DAYS, 7);
}

/** Days before the sell back that the reminder email goes out (7 for a 30-day window, 2 for the 7-day one). */
export function welcomeReminderLead(days: number) {
  return days >= 14 ? 7 : 2;
}

/** Last time this member did anything (never earlier than account creation). */
export async function lastActive(db: PrismaClient, customer: { id: string; createdAt: Date }) {
  const [visit, session, opening, ledger] = await Promise.all([
    db.siteVisit.findFirst({ where: { customerId: customer.id }, orderBy: { lastSeenAt: "desc" }, select: { lastSeenAt: true } }),
    db.siteSession.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.siteOpening.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.siteLedger.findFirst({ where: { customerId: customer.id, kind: { in: ACTIVE_KINDS }, NOT: { note: { startsWith: "Auto Sell Back" } } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  return new Date(Math.max(customer.createdAt.getTime(), visit?.lastSeenAt.getTime() ?? 0, session?.createdAt.getTime() ?? 0, opening?.createdAt.getTime() ?? 0, ledger?.createdAt.getTime() ?? 0));
}

/** One pass: remind at (days − lead), sell back at days. Returns counts. */
export async function runWelcomeExpiry(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  const env = deps.env ?? process.env;
  if (env.SITE_WELCOME_EXPIRY === "off") return { reminded: 0, sold: 0 };
  const soonest = Math.min(...[welcomeExpiryDays(env, new Date(0)), welcomeExpiryDays(env, now)].map((d) => d - welcomeReminderLead(d)));
  // Welcome Packs (priceBits 0, not demo) that still have cards in the member's vault.
  const openings = await db.siteOpening.findMany({ where: { priceBits: 0, demo: false, reversedAt: null, createdAt: { lt: new Date(now.getTime() - soonest * DAY) } }, select: { id: true, customerId: true, createdAt: true } });
  let reminded = 0, sold = 0;
  for (const o of openings) {
    const days = welcomeExpiryDays(env, o.createdAt);
    const lead = welcomeReminderLead(days);
    const held = await db.siteCopy.findMany({ where: { openingId: o.id, ownerId: o.customerId, status: "VAULTED" }, select: { id: true, title: true, image: true } });
    if (!held.length) continue;
    const customer = await db.siteCustomer.findUnique({ where: { id: o.customerId } });
    if (!customer || customer.closedAt || customer.frozenAt) continue;
    const since = await lastActive(db, customer);
    const idle = now.getTime() - since.getTime();
    if (idle >= days * DAY) {
      const done = await db.$transaction(async (tx) => {
        await lockKey(tx, `site-customer:${customer.id}`);
        const bonus = await buybackBonusFor(tx, customer.id);
        const lock = !(await unlocked(tx, customer)); // Locked Cardbits apply here too (Dec 6 2026)
        const out: { title: string; bits: number }[] = [];
        for (const c of held) {
          try {
            const q = await quoteSellBack(tx, customer.id, c.id, bonus);
            const split = await sellBackCopy(tx, customer.id, q, `welcome-expire:${c.id}`, lock);
            await tx.siteLedger.updateMany({ where: { idempotencyKey: `welcome-expire:${c.id}` }, data: { note: `Auto Sell Back after ${days} days inactive: ${q.copy.title}` + (split.locked ? ` (${split.locked} Locked Until First Top-Up)` : "") } });
            out.push({ title: q.copy.title, bits: q.offer });
          } catch (e) {
            // No offer right now, or the member just moved it: leave it and try again next pass.
            if (!(e instanceof StoreError)) throw e;
          }
        }
        return out;
      }, { timeout: 20_000 });
      sold += done.length;
    } else if (idle >= (days - lead) * DAY) {
      const deadline = new Date(since.getTime() + days * DAY).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" });
      await sendEmail(deps, "welcome_expiring", customer.email, { cards: held.map((c) => c.title), images: held.map((c) => c.image), deadline, days }, `${o.id}:${since.toISOString().slice(0, 10)}`)
        .then(() => reminded++)
        .catch((e) => console.error("[welcome-expiry] reminder failed", (e as Error).message));
    }
  }
  return { reminded, sold };
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startWelcomeExpiryClock(deps: () => EmailDeps) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_WELCOME_EXPIRY === "off") return;
  timer = setInterval(() => {
    const d = deps();
    void onceAcrossCopies(d.db, "welcome-expiry", 60 * 60_000, async () => {
      await runWelcomeExpiry(d).catch(() => console.error("Cardbit Welcome Pack expiry will retry."));
      await logWelcomeStats(d.db); // cost watch (Trevor, Dec 5 2026)
    }).catch(() => {});
  }, 60 * 60_000);
  timer.unref();
  setTimeout(() => void onceAcrossCopies(deps().db, "welcome-stats-boot", 10 * 60_000, () => logWelcomeStats(deps().db)).catch(() => {}), 90_000).unref();
}
