// Unused Welcome Pack cards (Trevor, Dec 5 2026: "a lot of abandoned accounts with cards in them. How should we prevent
// holding those cards forever?"; 30 days approved). When an account has had no activity for SITE_WELCOME_EXPIRY_DAYS
// (default 30), the cards still held from its free Welcome Pack are sold back automatically at the Sell Back offer of
// that moment (normal BUYBACK ledger rows, note "Auto Sell Back"), so the copies return to stock and the member keeps
// the value as Cardbits. A reminder email goes out 7 days before. Paid cards are never touched (12-month rule applies).
// Activity = using the site while signed in (SiteVisit.lastSeenAt), signing in (SiteSession), any pack opening, or the member's own Cardbits
// activity (top-ups, packs, singles, Sell Backs, shipping, rewards, Pack Pass). SITE_WELCOME_EXPIRY=off stops it.
import type { PrismaClient } from "@prisma/client";
import { buybackBonusFor } from "../play/pass-perks.server";
import { StoreError, lockKey, quoteSellBack, sellBackCopy } from "../store/store.server";
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { logWelcomeStats } from "./welcome-stats.server";

const DAY = 864e5;
const ACTIVE_KINDS = ["TOPUP", "PACK", "SINGLE", "BUYBACK", "SHIPPING", "REWARD", "SUBSCRIPTION", "GIFT", "BUYLIST"];

export function welcomeExpiryDays(env: NodeJS.ProcessEnv = process.env) {
  const n = Number(env.SITE_WELCOME_EXPIRY_DAYS);
  return Number.isSafeInteger(n) && n >= 7 && n <= 365 ? n : 30;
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

/** One pass: remind at (days − 7), sell back at days. Returns counts. */
export async function runWelcomeExpiry(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  const env = deps.env ?? process.env;
  if (env.SITE_WELCOME_EXPIRY === "off") return { reminded: 0, sold: 0 };
  const days = welcomeExpiryDays(env);
  // Welcome Packs (priceBits 0, not demo) that still have cards in the member's vault.
  const openings = await db.siteOpening.findMany({ where: { priceBits: 0, demo: false, reversedAt: null, createdAt: { lt: new Date(now.getTime() - (days - 7) * DAY) } }, select: { id: true, customerId: true } });
  let reminded = 0, sold = 0;
  for (const o of openings) {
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
        const out: { title: string; bits: number }[] = [];
        for (const c of held) {
          try {
            const q = await quoteSellBack(tx, customer.id, c.id, bonus);
            await sellBackCopy(tx, customer.id, q, `welcome-expire:${c.id}`);
            await tx.siteLedger.updateMany({ where: { idempotencyKey: `welcome-expire:${c.id}` }, data: { note: `Auto Sell Back after ${days} days inactive: ${q.copy.title}` } });
            out.push({ title: q.copy.title, bits: q.offer });
          } catch (e) {
            // No offer right now, or the member just moved it: leave it and try again next pass.
            if (!(e instanceof StoreError)) throw e;
          }
        }
        return out;
      }, { timeout: 20_000 });
      sold += done.length;
    } else if (idle >= (days - 7) * DAY) {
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
    void runWelcomeExpiry(deps()).catch(() => console.error("Cardbit Welcome Pack expiry will retry."));
    void logWelcomeStats(deps().db); // cost watch (Trevor, Dec 5 2026)
  }, 60 * 60_000);
  timer.unref();
  setTimeout(() => void logWelcomeStats(deps().db), 90_000).unref();
}
