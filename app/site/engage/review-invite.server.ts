/**
 * Trustpilot invitation 3 days after a delivery (Trevor, Dec 28 2026, card "Build both, staff only first": "The review emails
 * get built but stay off until you say yes again"). Trustpilot sends the email and the review carries its Verified label. We send
 * a separate trigger email to our own Trustpilot address (its Automatic Feedback Service); the customer never gets that one.
 *
 * SITE_REVIEW_INVITES: "off" (default: nothing here runs and the delivery email asks as before), "staff" (staff and company test
 * accounts, to try it), "on" (every customer). It also stays off until TRUSTPILOT_AFS_EMAIL holds our Trustpilot address.
 * SITE_REVIEW_INVITE_CAP: invitations a calendar month, default 290 (the Plus plan sends 300).
 *
 * Rules (Trustpilot guidelines + FTC 16 CFR 465): everyone with a delivery is invited the same way at the same point, whatever they
 * pulled or spent and however it went; no reward. Nobody is asked twice in 90 days, across this, the delivery email, the
 * on-site card and the Mail Day reply. In "on", staff accounts are never asked: a business can't review itself.
 *
 * At delivery each shipment gets one answer:
 *   asked in the last 90 days  -> the delivery email goes without the review box
 *   room left this month       -> an invitation waits 3 days, and the delivery email goes without the box
 *   the month is full          -> the delivery email asks, as it does today
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";
import { advisoryLock } from "../core/lock-wait.server";
import { onceAcrossCopies } from "../core/lease.server";
import type { Mailer } from "../email/mailer.server";
import { COOLDOWN_DAYS, inviteAddress, inviteMode, invitesFor, lastAskAt, recordReviewAsk } from "./review-ask.server";

type Env = NodeJS.ProcessEnv;
type Tx = Prisma.TransactionClient;
const DAY = 86_400_000;
const HOUR = 3_600_000;
export const INVITE_DELAY_DAYS = 3;
/** An invitation that waited this long past its day is dropped (the switch was off, or mail was down). */
const STALE_DAYS = 14;
const MAX_TRIES = 5;

const PREFIX = "site-review-invite:";
const monthKey = (d: Date) => `site-review-invites:${d.toISOString().slice(0, 7)}`;
export const inviteCap = (env: Env = process.env) => {
  const n = Number((env.SITE_REVIEW_INVITE_CAP ?? "").trim() || NaN);
  return Number.isInteger(n) && n >= 0 ? n : 290;
};

type Invite = { customerId: string; dueAt: string; status: "queued" | "sent" | "skipped" | "canceled"; tries?: number; at?: string; why?: string };
const parse = (v: string): Invite | null => {
  try {
    return JSON.parse(v) as Invite;
  } catch {
    return null;
  }
};
const queuedRows = (db: PrismaClient | Tx, customerId?: string) =>
  db.appValue.findMany({ where: { AND: [{ key: { startsWith: PREFIX } }, { value: { contains: '"status":"queued"' } }, ...(customerId ? [{ value: { contains: `"customerId":"${customerId}"` } }] : [])] } });

/** Takes one of this month's invitations; false when they have run out. Atomic across copies. */
async function takeOne(tx: Tx, due: Date, env: Env, now: Date) {
  const cap = inviteCap(env);
  if (cap < 1) return false;
  const rows = await tx.$queryRaw<{ key: string }[]>`
    INSERT INTO "AppValue" ("key", "value", "updatedAt") VALUES (${monthKey(due)}, '1', ${now})
    ON CONFLICT ("key") DO UPDATE SET "value" = ("AppValue"."value"::int + 1)::text, "updatedAt" = EXCLUDED."updatedAt"
    WHERE "AppValue"."value"::int < ${cap}
    RETURNING "key"`;
  return rows.length > 0;
}

/** Runs when a shipment is delivered: true when the delivery email should ask for a review itself. Never throws. */
export async function deliveryEmailAsks(db: PrismaClient, ship: { id: string; customerId: string; toEmail: string | null }, env: Env = process.env, now = new Date()): Promise<boolean> {
  if (!inviteAddress(env) || inviteMode(env) === "off") return true;
  try {
    const customer = await db.siteCustomer.findUnique({ where: { id: ship.customerId }, select: { email: true, closedAt: true, signupMethod: true } });
    if (!customer || customer.closedAt || customer.signupMethod === "demo") return false;
    if (!invitesFor(customer.email, env)) return !(inviteMode(env) === "on" && isTestEmail(customer.email, env));
    return await db.$transaction(async (tx) => {
      await advisoryLock(tx, `site-review-ask:${ship.customerId}`); // two packages delivered together ask once
      const key = PREFIX + ship.id;
      if (await tx.appValue.findUnique({ where: { key } })) return false;
      const last = await lastAskAt(tx, ship.customerId, env, now, ship.id);
      if (last && now.getTime() - last.getTime() < COOLDOWN_DAYS * DAY) return false;
      const due = new Date(now.getTime() + INVITE_DELAY_DAYS * DAY);
      const queued = await takeOne(tx, due, env, now);
      if (queued) await tx.appValue.create({ data: { key, value: JSON.stringify({ customerId: ship.customerId, dueAt: due.toISOString(), status: "queued" } satisfies Invite) } });
      await recordReviewAsk(tx, ship.customerId, `delivered:${ship.id}`, "shown", now);
      return !queued;
    });
  } catch (err) {
    console.error("[review-invite] delivery check failed", (err as Error).message);
    return false; // not knowing whether they were asked already, don't ask
  }
}

/** Whether the Mail Day reply should ask this customer. An invitation that hasn't gone out yet doesn't count: the reply replaces it. */
export async function mailDayAsks(db: PrismaClient, customerId: string, email: string, env: Env = process.env, now = new Date()): Promise<boolean> {
  if (!invitesFor(email, env)) return !(inviteAddress(env) && inviteMode(env) === "on" && isTestEmail(email, env));
  if ((await queuedRows(db, customerId)).length) return true;
  const last = await lastAskAt(db, customerId, env, now);
  return !last || now.getTime() - last.getTime() >= COOLDOWN_DAYS * DAY;
}

/** The Mail Day reply asked: remember it, and drop an invitation that was still waiting. */
export async function mailDayAsked(db: PrismaClient, customerId: string, email: string, shipmentId: string, env: Env = process.env, now = new Date()) {
  if (!invitesFor(email, env) || !(await mailDayAsks(db, customerId, email, env, now))) return;
  for (const row of await queuedRows(db, customerId)) {
    const inv = parse(row.value);
    if (inv) await db.appValue.updateMany({ where: { key: row.key, value: row.value }, data: { value: JSON.stringify({ ...inv, status: "canceled", at: now.toISOString(), why: "mail day reply" }) } });
  }
  await recordReviewAsk(db, customerId, `delivered:${shipmentId}`, "shown", now);
}

/** The trigger email Trustpilot reads. The snippet is in the HTML and the plain text, in case a mail server strips scripts. */
export function triggerEmail(to: string, c: { name: string | null; email: string }, shipmentId: string) {
  const first = (c.name ?? "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’.-]/gu, "").slice(0, 40);
  const json = JSON.stringify({ recipientName: first || "Collector", recipientEmail: c.email, referenceId: shipmentId, locale: "en-US" }, null, 2);
  const snippet = `<script type="application/json+trustpilot">\n${json}\n</script>`;
  return {
    to,
    subject: `Cardbit Delivery ${shipmentId}`,
    html: `${snippet}\n<p>Cardbit delivery ${shipmentId}</p>`,
    text: `Cardbit delivery ${shipmentId}\n\n${snippet}\n`,
    idempotencyKey: `review-invite:${shipmentId}`,
    tags: { kind: "review_invite" },
  };
}

/** Hourly: hands every invitation whose day has come to Trustpilot. */
export async function sendDueInvites(deps: { db: PrismaClient; mailer: Mailer; env?: Env }, now = new Date()) {
  const env = deps.env ?? process.env;
  const out = { sent: 0, skipped: 0, failed: 0 };
  const to = inviteAddress(env);
  if (!to || inviteMode(env) === "off") return out;
  for (const row of await queuedRows(deps.db)) {
    const inv = parse(row.value);
    if (!inv || new Date(inv.dueAt).getTime() > now.getTime()) continue;
    const shipmentId = row.key.slice(PREFIX.length);
    const save = async (from: string, next: Partial<Invite>) => {
      const value = JSON.stringify({ ...inv, at: now.toISOString(), ...next });
      return (await deps.db.appValue.updateMany({ where: { key: row.key, value: from }, data: { value } })).count === 1 ? value : null;
    };
    const [customer, ship] = await Promise.all([
      deps.db.siteCustomer.findUnique({ where: { id: inv.customerId }, select: { email: true, name: true, closedAt: true, signupMethod: true } }),
      deps.db.siteShipment.findUnique({ where: { id: shipmentId }, select: { status: true } }),
    ]);
    const why = now.getTime() - new Date(inv.dueAt).getTime() > STALE_DAYS * DAY ? "too late"
      : !customer || customer.closedAt || customer.signupMethod === "demo" ? "no account"
      : ship?.status !== "DELIVERED" ? "not delivered"
      : !invitesFor(customer.email, env) ? "not invited in this mode" : "";
    if (why || !customer) {
      if (await save(row.value, { status: "skipped", why })) out.skipped++;
      continue;
    }
    // Marked as sent first, so two copies can never both send it.
    const sent = await save(row.value, { status: "sent" });
    if (!sent) continue;
    try {
      await deps.mailer.send(triggerEmail(to, customer, shipmentId));
      out.sent++;
    } catch (err) {
      const tries = (inv.tries ?? 0) + 1;
      await save(sent, tries < MAX_TRIES ? { status: "queued", tries } : { status: "skipped", tries, why: "mail failed" });
      console.error("[review-invite] send failed", shipmentId, (err as Error).message);
      out.failed++;
    }
  }
  if (out.sent || out.skipped || out.failed) console.info("[review-invite]", JSON.stringify(out));
  return out;
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startReviewInviteClock(deps: () => { db: PrismaClient; mailer: Mailer; env?: Env }) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  if (!inviteAddress(process.env) || inviteMode(process.env) === "off") return; // a change of the switch restarts the site
  const tick = () => void onceAcrossCopies(deps().db, "review-invites", HOUR, () => sendDueInvites(deps())).catch((err) => console.error("[review-invite] tick failed", (err as Error).message));
  setTimeout(tick, 60_000).unref?.();
  timer = setInterval(tick, HOUR);
  timer.unref?.();
}
