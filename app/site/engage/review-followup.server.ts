// The Trustpilot review email (Trevor, Dec 25 2026: invite customers to review us after their Mail Day photo is paid).
//
// One email, 5 days after a package is delivered, to every customer. 9 in 10 Mail Day photos arrive within 2 days of
// delivery (51 photos, Dec 25 2026), so photo senders get it after their photo is paid, and everyone else gets the
// same email on the same day. Trustpilot's guidelines ask for exactly that: "one invite per experience", everyone
// invited "in the same way, and at the same point in the customer journey", and no incentive.
//
// Rules this file keeps, on top of the ones in review-ask.server.ts:
//   - One ask per package. While SITE_REVIEW_FOLLOWUP=on the delivered email and the on-site card leave the delivery
//     ask out; this file only emails about packages whose delivered email left it out (payload.review === false).
//   - At most one ask per customer every 90 days, counting the on-site card, this email and older delivered emails.
//   - Never picks people by what they pulled, spent, said to support or sent for Mail Day, and never mentions the
//     Mail Day reward.
//   - Skips closed, frozen and demo accounts and anyone who unsubscribed from Cardbit email.
// Goes out between 5 and 9 PM CT (Trevor: customers are around in the evening).
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { onceAcrossCopies } from "../core/lease.server";
import { COOLDOWN_DAYS, askedLately, recordReviewAsk, reviewFollowupOn } from "./review-ask.server";

const DAY = 86_400_000;
const HOUR = 3_600_000;
export const FOLLOWUP_DAYS = 5;
/** A package this many days past delivery is too old to ask about (switch turned off for a while, outage). */
export const FOLLOWUP_MAX_DAYS = 14;
const SEND_FROM_HOUR = 17;
const SEND_UNTIL_HOUR = 21;

const hourCT = (d: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(d));

/** One pass. Returns how many review emails went out. */
export async function runReviewFollowups(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  if (!reviewFollowupOn(deps.env ?? process.env)) return { due: 0, sent: 0 };
  const hour = hourCT(now);
  if (hour < SEND_FROM_HOUR || hour >= SEND_UNTIL_HOUR) return { due: 0, sent: 0 };

  const delivered = await db.siteEmail.findMany({
    where: { kind: "shipment_delivered", status: "SENT", createdAt: { gte: new Date(now.getTime() - COOLDOWN_DAYS * DAY) } },
    orderBy: { createdAt: "asc" },
    select: { to: true, payload: true, createdAt: true },
  });
  const rows = delivered.map((r) => ({ to: r.to, at: r.createdAt.getTime(), ...(r.payload as { shipmentId?: string; review?: boolean }) }));
  /** Addresses whose delivered email already carried the ask in the last 90 days. */
  const askedThere = new Set(rows.filter((r) => r.review !== false).map((r) => r.to));
  const due = rows.filter((r) => r.review === false && r.shipmentId && now.getTime() - r.at >= FOLLOWUP_DAYS * DAY && now.getTime() - r.at < FOLLOWUP_MAX_DAYS * DAY);

  let sent = 0;
  for (const r of due) {
    try {
      if (askedThere.has(r.to)) continue;
      const shipmentId = r.shipmentId!;
      const ship = await db.siteShipment.findUnique({ where: { id: shipmentId }, select: { customerId: true, status: true } });
      if (!ship || ship.status !== "DELIVERED") continue;
      const customer = await db.siteCustomer.findUnique({ where: { id: ship.customerId }, select: { closedAt: true, frozenAt: true, signupMethod: true } });
      if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") continue;
      const m = await db.siteMarketing.findUnique({ where: { customerId: ship.customerId }, select: { emailOptInAt: true, emailOptOutAt: true } });
      if (m?.emailOptOutAt && !(m.emailOptInAt && m.emailOptInAt > m.emailOptOutAt)) continue;
      const key = `delivered:${shipmentId}`;
      if (await askedLately(db, ship.customerId, key, now)) continue;
      // The outbox sends one review_request per shipment, whatever happens to the next line.
      await sendEmail(deps, "review_request", r.to, { shipmentId }, shipmentId);
      await recordReviewAsk(db, ship.customerId, key, "emailed", now);
      sent++;
    } catch (e) {
      console.error(`[review-followup] shipment ${r.shipmentId} failed, will retry:`, (e as Error).message);
    }
  }
  if (sent) console.info(`[review-followup] ${sent} review emails sent`);
  return { due: due.length, sent };
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startReviewFollowupClock(deps: () => EmailDeps) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !reviewFollowupOn()) return;
  const run = () => {
    const d = deps();
    void onceAcrossCopies(d.db, "review-followup", HOUR, () => runReviewFollowups(d)).catch((e) => console.error("[review-followup] will retry.", (e as Error).message));
  };
  timer = setInterval(run, HOUR);
  timer.unref();
  // Also shortly after boot: frequent deploys would otherwise keep resetting the hour.
  setTimeout(run, 180_000).unref();
}
