// Unused Welcome Pack cards (Trevor, Dec 5 2026: "a lot of abandoned accounts with cards in them. How should we prevent
// holding those cards forever?"). Cards still held from the free Welcome Pack are sold back automatically at the Sell
// Back offer of that moment (normal BUYBACK ledger rows, note "Auto Sell Back"), so the copies return to stock and the
// member keeps the value as Cardbits.
// Dec 6 2026: 7 days, reminder at day 5 (claims before WELCOME_EXPIRY_CUTOFF kept 30 days).
// Dec 9 2026 (Trevor: "people who haven't topped up active or not ... build in a reminder to notify them in case they do
// log back in. Say 'Your Card Will Be Bought Back @'"): the clock now runs from the CLAIM, not from inactivity. Signing
// in or using the site no longer resets it. It applies only while the account has never paid: a credited Cardbits top-up
// (gift card purchases don't count) or a paid Pack Pass month keeps the cards for good (then the 12-month rule applies).
// Staff accounts are skipped. Cards requested for shipping (SHIP_LOCKED) or already shipped are never touched.
// Claims before the cutoff had 30 days; since Dec 11 2026 (Trevor) they get 7 too, still never sooner than 2 days after the reminder.
// Notice: the day-before-lead reminder email + a bell notice "Your Card Will Be Bought Back @ <date> CT", and the
// account state carries welcomeBuyback {at, cards} so a top bar shows it on every page when they come back.
// Never sooner than MIN_NOTICE after that reminder went out (covers claims whose window was already short at rollout).
// SITE_WELCOME_EXPIRY=off stops it.
import { unlocked } from "./unlock.server";
import { buybackBonusFor } from "../play/pass-perks.server";
import { StoreError, lockKey, quoteSellBack, sellBackCopy } from "../store/store.server";
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { addNotice } from "../engage/notices.server";
import { logWelcomeStats } from "./welcome-stats.server";
import { onceAcrossCopies } from "../core/lease.server";
import { DAY, ctWhen, keepsWelcomeCards, noticeKey, remindedAtFor, welcomeDeadline, welcomeExpiryDays, welcomeReminderLead } from "./welcome-buyback.server";
export { MIN_NOTICE, WELCOME_EXPIRY_CUTOFF, ctWhen, keepsWelcomeCards, welcomeBuybackFor, welcomeDeadline, welcomeExpiryDays, welcomeReminderLead } from "./welcome-buyback.server";

/**
 * Early run (Trevor, Dec 13 2026: "buyback the cards that are set to be bought back today"). SITE_WELCOME_EXPIRY_PULL_IN
 * = an ISO time: reminded claims whose sell back falls at or before it are sold back on the next pass instead of at
 * their own time. Claims not yet reminded are never pulled in (their deadline is always 2+ days after the reminder).
 */
export function welcomePullIn(env: NodeJS.ProcessEnv = process.env) {
  const v = env.SITE_WELCOME_EXPIRY_PULL_IN;
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** One pass: remind at (deadline − lead), sell back at the deadline. Returns counts. */
export async function runWelcomeExpiry(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  const env = deps.env ?? process.env;
  if (env.SITE_WELCOME_EXPIRY === "off") return { reminded: 0, sold: 0 };
  const pullIn = welcomePullIn(env);
  const soonest = Math.min(...[welcomeExpiryDays(env, new Date(0)), welcomeExpiryDays(env, now)].map((d) => d - welcomeReminderLead(d)));
  // Welcome Packs (priceBits 0, not demo) old enough for a reminder.
  const openings = await db.siteOpening.findMany({ where: { priceBits: 0, demo: false, promo: null, reversedAt: null, createdAt: { lt: new Date(now.getTime() - soonest * DAY) } }, select: { id: true, customerId: true, createdAt: true }, orderBy: { createdAt: "asc" } });
  let reminded = 0, sold = 0, failed = 0;
  for (const o of openings) {
    // One claim that fails is logged and tried again next pass; it never stops the others (Dec 21 2026: one bad card
    // held up every sell back and reminder behind it for a day).
    try {
      const days = welcomeExpiryDays(env, o.createdAt);
      const lead = welcomeReminderLead(days);
      const held = await db.siteCopy.findMany({ where: { openingId: o.id, ownerId: o.customerId, status: "VAULTED" }, select: { id: true, title: true, image: true } });
      if (!held.length) continue;
      const customer = await db.siteCustomer.findUnique({ where: { id: o.customerId } });
      if (!customer || customer.closedAt || customer.frozenAt) continue;
      if (await keepsWelcomeCards(db, customer)) continue; // paid: the cards stay
      const remindedAt = await remindedAtFor(db, customer.id, o.id);
      const deadline = welcomeDeadline(o.createdAt, days, remindedAt, now);
      if (remindedAt && (now >= deadline || (pullIn && deadline <= pullIn))) {
        const done = await db.$transaction(async (tx) => {
          await lockKey(tx, `site-customer:${customer.id}`);
          if (await keepsWelcomeCards(tx, customer)) return []; // topped up a moment ago
          const bonus = await buybackBonusFor(tx, customer.id);
          const lock = !(await unlocked(tx, customer)); // Locked Cardbits apply here too (Dec 6 2026)
          const out: { title: string; bits: number }[] = [];
          for (const c of held) {
            try {
              const q = await quoteSellBack(tx, customer.id, c.id, bonus);
              // Keyed by claim AND card: a card sold back once can be won again in someone else's Welcome Pack.
              const key = `welcome-expire:${o.id}:${c.id}`;
              const split = await sellBackCopy(tx, customer.id, q, key, lock);
              await tx.siteLedger.updateMany({ where: { idempotencyKey: key }, data: { note: `Auto Sell Back of Welcome Pack card after ${days} days: ${q.copy.title}` + (split.locked ? ` (${split.locked} Locked Until First Top-Up)` : "") } });
              out.push({ title: q.copy.title, bits: q.offer });
            } catch (e) {
              // No offer right now, or the member just moved it: leave it and try again next pass.
              if (!(e instanceof StoreError)) throw e;
            }
          }
          return out;
        }, { timeout: 20_000 });
        sold += done.length;
        if (done.length) {
          const total = done.reduce((s, x) => s + x.bits, 0);
          await addNotice(db, customer.id, {
            kind: "sellback",
            title: done.length === 1 ? "Your Welcome Pack Card Was Bought Back" : "Your Welcome Pack Cards Were Bought Back",
            body: `${done.map((x) => x.title).join(", ")} sold back for ${total.toLocaleString("en-US")} Cardbits.`,
            href: "/account",
            dedupeKey: `welcome-sold:${o.id}`,
          }).catch(() => null);
        }
      } else if (!remindedAt && now.getTime() >= o.createdAt.getTime() + (days - lead) * DAY) {
        // Reminder: the bell notice first (it anchors the deadline), then the email.
        const at = welcomeDeadline(o.createdAt, days, now, now);
        const when = ctWhen(at);
        const n = held.length;
        await addNotice(db, customer.id, {
          kind: "sellback",
          title: `Your ${n === 1 ? "Card" : "Cards"} Will Be Bought Back @ ${when}`,
          body: `Your free Welcome Pack ${n === 1 ? "card" : "cards"} (${held.map((c) => c.title).join(", ")}) will be sold back for Cardbits then. Top up any amount, or request shipping, to keep ${n === 1 ? "it" : "them"}.`,
          href: "/vault",
          dedupeKey: noticeKey(o.id),
          at: now, // anchors the deadline (same as the clock in production)
        });
        const deadlineText = at.toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).replace(/, (\d+:\d+)/, " at $1") + " CT";
        await sendEmail(deps, "welcome_expiring", customer.email, { cards: held.map((c) => c.title), images: held.map((c) => c.image), deadline: deadlineText, days }, `${o.id}:claim`)
          .then(() => reminded++)
          .catch((e) => console.error("[welcome-expiry] reminder failed", (e as Error).message));
      }
    } catch (e) {
      failed++;
      console.error(`[welcome-expiry] claim ${o.id} failed, will retry:`, (e as Error).message);
    }
  }
  if (failed) console.error(`[welcome-expiry] ${failed} claim(s) failed this pass; ${sold} sold, ${reminded} reminded`);
  return { reminded, sold };
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startWelcomeExpiryClock(deps: () => EmailDeps) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_WELCOME_EXPIRY === "off") return;
  timer = setInterval(() => {
    const d = deps();
    void onceAcrossCopies(d.db, "welcome-expiry", 60 * 60_000, async () => {
      await runWelcomeExpiry(d).catch((e) => console.error("Cardbit Welcome Pack expiry will retry.", (e as Error).message));
      await logWelcomeStats(d.db); // cost watch (Trevor, Dec 5 2026)
    }).catch(() => {});
  }, 60 * 60_000);
  timer.unref();
  // Also run ~2 min after boot (Dec 13 2026: deploys every <60 min reset the interval, so the hourly pass never ran
  // and due sell backs waited). The shared lease still keeps it to once an hour across copies and restarts.
  setTimeout(() => {
    const d = deps();
    void onceAcrossCopies(d.db, "welcome-expiry", 60 * 60_000, () => runWelcomeExpiry(d).catch((e) => console.error("Cardbit Welcome Pack expiry will retry.", (e as Error).message))).catch(() => {});
  }, 120_000).unref();
  if (welcomePullIn()) {
    // Early run ~2 min after boot (once across copies), then the hourly pass as usual.
    setTimeout(() => void onceAcrossCopies(deps().db, "welcome-expiry-early", 6 * 60 * 60_000, async () => {
      const r = await runWelcomeExpiry(deps());
      console.log(`[welcome-expiry] early run until ${process.env.SITE_WELCOME_EXPIRY_PULL_IN}: sold ${r.sold}, reminded ${r.reminded}`);
    }).catch((e) => console.error("[welcome-expiry] early run failed", (e as Error).message)), 120_000).unref();
  }
  setTimeout(() => void onceAcrossCopies(deps().db, "welcome-stats-boot", 10 * 60_000, () => logWelcomeStats(deps().db)).catch(() => {}), 90_000).unref();
}
