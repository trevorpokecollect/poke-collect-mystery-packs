// Klaviyo for the standalone site (cardbit.com). Trevor, Nov 25: rebuild the Shopify-era Cardbit emails on the
// new site. The site sends Klaviyo two things:
//   1. Marketing consent (email / text) from SiteMarketing, so Klaviyo's Email List and welcome flow work.
//   2. Events that the flows trigger on (see METRICS). Rows go into SiteKlaviyoEvent first (deduplicated),
//      then a 5-minute clock sends them.
// Off unless KLAVIYO_PRIVATE_KEY is set on app-site. The key must belong to Cardbit's Klaviyo account: the
// account name is checked before anything is sent, so a Poke-Collect key can never receive Cardbit data.
// Only customers who currently have marketing consent get events. Transactional email stays on Resend.

import { cardImage } from "../core/card-image";
import { createHash } from "node:crypto";
import { isTestPhone } from "../core/test-accounts.server";
import { Prisma, type PrismaClient, type SiteCustomer, type SiteMarketing } from "@prisma/client";
import { trustpilotConfig } from "../engage/review-ask.server";
import { onceAcrossCopies } from "../core/lease.server";
import { confirmSms } from "../promos/promos.server";

// Abandoned top-up offer (Trevor Dec 6 2026): each "Started Cardbits Top-Up" says which bonus that person can
// actually earn, so the email shows only that one. First purchase: the +20% First Top-Up Bonus (when on) and the
// Cardbits held until a first top-up (sign-up rewards + Locked Cardbits), never promised when they have none.
// Repeat buyers: the retention code (SITE_RETENTION_CODE, default COMEBACK10) while it's active and unused by them.
const noOffer = (origin: string) => ({ first_topup: false, first_bonus_pct: 0, held_cardbits: 0, comeback_code: null as string | null, comeback_url: `${origin}/cardbits` });
async function topupOffers(db: PrismaClient, pending: { id: string; customerId: string }[], origin: string) {
  const out = new Map<string, ReturnType<typeof noOffer>>();
  if (!pending.length) return out;
  const [promos, held, ftbMod] = await Promise.all([
    import("../promos/promos.server"), import("../promos/unlocked-window.server"), import("../promos/first-topup.server"),
  ]);
  const code = (process.env.SITE_RETENTION_CODE ?? "COMEBACK10").trim().toUpperCase();
  const now = new Date();
  const promo = code ? await db.sitePromoCode.findUnique({ where: { code } }).catch(() => null) : null;
  const promoLive = !!promo && promo.active && !promo.firstTopupOnly && (!promo.startsAt || promo.startsAt <= now) && (!promo.endsAt || now < promo.endsAt);
  const ftb = ftbMod.firstTopupConfig();
  for (const t of pending) {
    try {
      const o = noOffer(origin);
      if (!(await promos.hasFirstPurchase(db, t.customerId, t.id))) {
        const customer = await db.siteCustomer.findUnique({ where: { id: t.customerId }, select: { id: true, email: true } });
        o.first_topup = true;
        o.first_bonus_pct = ftb.on ? ftb.pct : 0;
        o.held_cardbits = customer ? (await held.heldView(db, customer as never)).bits : 0;
      } else if (promoLive && !(await db.siteTopup.count({ where: { customerId: t.customerId, promoCode: code, status: { not: "PENDING" } } }))) {
        o.comeback_code = code;
        o.comeback_url = `${origin}/cardbits?promo=${encodeURIComponent(code)}`;
      }
      out.set(t.id, o);
    } catch {
      // leave the plain email
    }
  }
  return out;
}

export const METRICS = {
  viewed: "Viewed Item", // R01 Browse Reminder
  shortfall: "Not Enough Cardbits", // R02 (was Saved Cart; Trevor chose this Nov 25)
  topupStarted: "Started Cardbits Top-Up", // R03 / R04 checkout reminders
  toppedUp: "Topped Up Cardbits", // conversion filter for R03 / R04
  opened: "Opened Pack", // conversion filter for W05, audience for R05
  restocked: "Pack Restocked", // R05 Pack Edition Restock
  backInStock: "Wanted Card Back In Stock", // R06 Exact Single Restock
  // Trustpilot review email 2 days after delivery (Dec 2 2026). Every delivered shipment, no filter on what was in it.
  delivered: "Shipment Delivered",
  // Retention flows (Trevor approved Dec 6 2026): low balance, ship your hit, Pack Pass invite after the 3rd top-up.
  lowBalance: "Low Cardbits Balance", // balance below the cheapest pack, 1h+ after the last paid opening
  hitWaiting: "Hit Waiting To Ship", // an Epic/Legendary pull still in the Vault 24-72h after the opening
  passStarted: "Started Pack Pass", // suppression for the Pack Pass invite
  // Trevor, Dec 21 2026: texts go to the engaged segment by default, "but also add new accounts". Klaviyo's own
  // profile Created / Subscribed dates cover the whole imported list, so the site sends its own signup event.
  created: "Created Account",
} as const;

/** Tiers that count as a "hit" for the Ship Your Hit email, best first. */
export const HIT_TIERS = ["Mythic", "Legendary", "Epic"];
const PULL_TIERS = ["Mythic", "Legendary", "Epic", "Rare", "Uncommon", "Common"];

const API = "https://a.klaviyo.com/api";
const REVISION = "2024-10-15";
const LOOKBACK_MS = 48 * 3600_000;
const CREATED_LOOKBACK_MS = 30 * 24 * 3600_000;
const MAX_ATTEMPTS = 8;
/** Events per sync pass, and how many go to Klaviyo at once (Klaviyo allows ~350 event calls a second). */
const SEND_LIMIT = 1500;
const SEND_CONCURRENCY = 8;
/** Flow triggers older than this are skipped, not sent: a "you left a top-up" or "low balance" nudge hours late is
 *  wrong, so a backlog never turns into a burst of stale emails and texts (Dec 11 2026). History events (Opened Pack,
 *  Topped Up, Pack Pass, deliveries) are always sent, since flows use them as filters. */
const STALE_TRIGGER_MS = 6 * 3600_000;
const TRIGGER_METRICS: string[] = [METRICS.viewed, METRICS.shortfall, METRICS.topupStarted, METRICS.lowBalance, METRICS.hitWaiting, METRICS.backInStock, METRICS.restocked];

type Env = NodeJS.ProcessEnv;
export type Fetch = typeof fetch;
export type KlaviyoDeps = { db: PrismaClient; env?: Env; fetch?: Fetch; now?: () => Date; sleep?: (ms: number) => Promise<void> };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function klaviyoConfig(env: Env = process.env) {
  const key = (env.KLAVIYO_PRIVATE_KEY || "").trim();
  if (!key || env.KLAVIYO_SYNC === "off") return null;
  return {
    key,
    emailListId: (env.KLAVIYO_EMAIL_LIST_ID || "").trim() || null,
    smsListId: (env.KLAVIYO_SMS_LIST_ID || "").trim() || null,
    // Coming-soon waitlist signups; falls back to the Email List. A separate list keeps them out of the
    // regular welcome series (which promises the 200/300 Welcome Rewards, not the Founding Collector bonus).
    waitlistListId: (env.KLAVIYO_WAITLIST_LIST_ID || env.KLAVIYO_EMAIL_LIST_ID || "").trim() || null,
    accountName: (env.KLAVIYO_ACCOUNT_NAME || "Cardbit").trim().toLowerCase(),
    // "Pack Restocked" events (R05) are off unless KLAVIYO_RESTOCK_EVENTS=on (Dec 11 2026): no Klaviyo flow uses them,
    // and one event per past opener per restock (~190,000 a day) backed the whole event queue up for two days.
    restockEvents: env.KLAVIYO_RESTOCK_EVENTS === "on",
    origin: (env.SITE_ORIGIN || env.CARDBIT_SITE_URL || "https://cardbit.com").replace(/\/+$/, ""),
  };
}
type Config = NonNullable<ReturnType<typeof klaviyoConfig>>;

const headers = (cfg: Config) => ({
  Authorization: `Klaviyo-API-Key ${cfg.key}`,
  revision: REVISION,
  accept: "application/vnd.api+json",
  "content-type": "application/vnd.api+json",
});

class KlaviyoHttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call(deps: KlaviyoDeps, cfg: Config, method: string, path: string, body?: unknown) {
  const res = await (deps.fetch ?? fetch)(`${API}${path}`, { method, headers: headers(cfg), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new KlaviyoHttpError(res.status, `Klaviyo ${method} ${path} ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// ---- account guard ---------------------------------------------------------------------------

let verified: { keyHash: string; ok: boolean; name: string } | null = null;
const hashKey = (k: string) => createHash("sha256").update(k).digest("hex");

/** True only when the key's Klaviyo account name contains KLAVIYO_ACCOUNT_NAME (default "Cardbit"). */
export async function verifyAccount(deps: KlaviyoDeps, cfg: Config) {
  const keyHash = hashKey(cfg.key);
  if (verified?.keyHash === keyHash) return verified;
  // Klaviyo allows about 1 /accounts call a second; every app-site copy checks after a deploy, so wait and retry a
  // throttled check a couple of times instead of failing the whole sync pass (Dec 5 2026 logs: 429 every 5 minutes).
  let res: { data?: { attributes?: { contact_information?: { organization_name?: string; default_sender_name?: string } } }[] } | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await call(deps, cfg, "GET", "/accounts");
      break;
    } catch (e) {
      if (!(e instanceof KlaviyoHttpError) || e.status !== 429 || attempt >= 2) throw e;
      await (deps.sleep ?? sleep)(1000 + Math.floor(Math.random() * 2000));
    }
  }
  const a = res?.data?.[0]?.attributes;
  const name = String(a?.contact_information?.organization_name || a?.contact_information?.default_sender_name || "");
  verified = { keyHash, ok: name.toLowerCase().includes(cfg.accountName), name };
  if (!verified.ok) console.error(`[site-klaviyo] key belongs to "${name}", not ${cfg.accountName}; nothing will be sent.`);
  return verified;
}
export const resetKlaviyoAccountCheck = () => {
  verified = null;
};

// ---- consent ---------------------------------------------------------------------------------

/**
 * Bulk subscribe that survives a bad profile: Klaviyo rejects the whole job with a 400 pointing at one profile
 * (e.g. a +1 number outside the US/Canada sending regions, Dec 10 2026). Drop that profile and retry; the others
 * still go through. Returns how many profiles were dropped.
 */
// +1 area codes outside the US and Canada (Caribbean, Bermuda, US territories). Cardbit's toll-free sender covers only
// US and Canada, so Klaviyo refuses these numbers (Dec 10 2026) and they are never sent.
const NON_US_CA_AREA = new Set(["242", "246", "264", "268", "284", "340", "345", "441", "473", "649", "658", "664", "670", "671", "684", "721", "758", "767", "784", "787", "809", "829", "849", "868", "869", "876", "939"]);
export const textableNumber = (e164: string) => /^\+1\d{10}$/.test(e164) && !NON_US_CA_AREA.has(e164.slice(2, 5));

async function subscribeBulk(deps: KlaviyoDeps, cfg: Config, body: Parameters<typeof bulkJob>[3]) {
  return bulkJob(deps, cfg, "/profile-subscription-bulk-create-jobs", body);
}

/** Same drop-and-retry for bulk unsubscribe jobs (an opted-out number Klaviyo calls invalid failed every sync, Dec 10 2026). */
async function bulkJob(deps: KlaviyoDeps, cfg: Config, path: string, body: { data: Record<string, unknown> & { attributes: Record<string, unknown> & { profiles: { data: object[] } } } }) {
  let dropped = 0;
  for (let attempt = 0; attempt < 60; attempt++) {
    const profiles = body.data.attributes.profiles.data;
    if (!profiles.length) return dropped;
    try {
      await call(deps, cfg, "POST", path, body);
      return dropped;
    } catch (e) {
      const m = e instanceof KlaviyoHttpError && e.status === 400 ? /\/data\/attributes\/profiles\/data\/(\d+)/.exec(e.message) : null;
      const i = m ? Number(m[1]) : -1;
      if (i < 0 || i >= profiles.length) throw e;
      const phone = String((profiles[i] as { attributes?: { phone_number?: string } }).attributes?.phone_number ?? "");
      console.error(`[site-klaviyo] skipped a number Klaviyo refused (area ${phone.slice(2, 5) || "?"}): ${(e as Error).message.slice(150, 300)}`);
      body.data.attributes.profiles.data = profiles.filter((_, j) => j !== i);
      dropped++;
    }
  }
  throw new Error("[site-klaviyo] too many refused profiles in one subscribe job");
}

const emailOn = (m: Pick<SiteMarketing, "emailOptInAt" | "emailOptOutAt">) => !!m.emailOptInAt && (!m.emailOptOutAt || m.emailOptOutAt < m.emailOptInAt);
const smsOn = (m: Pick<SiteMarketing, "smsConfirmedAt" | "smsOptOutAt" | "smsPhone">) =>
  !!m.smsPhone && !!m.smsConfirmedAt && (!m.smsOptOutAt || m.smsOptOutAt < m.smsConfirmedAt);

// A number the customer entered with the consent box ticked but that Klaviyo hasn't confirmed yet.
const smsRequested = (m: Pick<SiteMarketing, "smsRequestedAt" | "smsOptOutAt" | "smsPhone">) =>
  !!m.smsPhone && !!m.smsRequestedAt && (!m.smsOptOutAt || m.smsOptOutAt < m.smsRequestedAt);

/**
 * Email Tasks (Dec 4 2026): unsubscribe one address from Cardbit email + text marketing right away, account or not
 * (waitlist-only people have no SiteMarketing row). Same account-name guard as the sync.
 */
export async function unsubscribeAddress(deps: KlaviyoDeps, email: string) {
  const cfg = klaviyoConfig(deps.env);
  if (!cfg) return { klaviyo: "off" as const };
  const account = await verifyAccount(deps, cfg);
  if (!account.ok) return { klaviyo: "wrong_account" as const };
  await stopMarketing(deps, cfg, { email });
  // The number comes from Klaviyo, because ours is already erased when an account is deleted.
  const [found] = await findProfiles(deps, cfg, `equals(email,${JSON.stringify(email)})`);
  if (found?.phone_number) await stopMarketing(deps, cfg, { email, phone_number: found.phone_number });
  return { klaviyo: "unsubscribed" as const };
}

const findProfiles = async (deps: KlaviyoDeps, cfg: Config, filter: string): Promise<{ email?: string | null; phone_number?: string | null }[]> => {
  const r = await call(deps, cfg, "GET", `/profiles?fields[profile]=email,phone_number&page[size]=100&filter=${encodeURIComponent(filter)}`);
  return ((r?.data ?? []) as { attributes?: { email?: string | null; phone_number?: string | null } }[]).map((p) => p.attributes ?? {});
};

/**
 * Unsubscribes one person from texts (with a number) or from emails (without one). Never both in one call: Klaviyo refuses a call that
 * includes texts without a number (400, Dec 24 2026: people who deleted their account stayed subscribed to both).
 */
const stopMarketing = (deps: KlaviyoDeps, cfg: Config, who: { email: string; phone_number?: string }) =>
  call(deps, cfg, "POST", "/profile-subscription-bulk-delete-jobs", {
    data: {
      type: "profile-subscription-bulk-delete-job",
      attributes: { profiles: { data: [{ type: "profile", attributes: { ...who, subscriptions: { [who.phone_number ? "sms" : "email"]: { marketing: { consent: "UNSUBSCRIBED" } } } } }] } },
    },
  });

const ERASED_KEY = "klaviyo-erased-unsub";
/**
 * One time (Trevor, Dec 28 2026): people who deleted their account while the refused call above was live are still subscribed. Their address
 * is erased here, so find them in Klaviyo by account id. An address or number that an account uses again is left alone.
 */
export async function unsubscribeErased(deps: KlaviyoDeps, cfg: Config) {
  const { db } = deps;
  if (await db.siteSharedValue.findUnique({ where: { key: ERASED_KEY } })) return;
  const gone = await db.siteCustomer.findMany({ where: { email: { endsWith: "@erased.cardbit.invalid" } }, select: { id: true }, take: 100 });
  const people = gone.length ? await findProfiles(deps, cfg, `any(external_id,${JSON.stringify(gone.map((c) => c.id))})`) : [];
  let stopped = 0;
  for (const { email, phone_number } of people) {
    if (!email || (await db.siteCustomer.count({ where: { email: email.toLowerCase() } }))) continue;
    await stopMarketing(deps, cfg, { email });
    if (phone_number && !(await db.siteMarketing.count({ where: { smsPhone: phone_number } })))
      await stopMarketing(deps, cfg, { email, phone_number }).catch((e) => console.error("[site-klaviyo] erased account: texts refused", (e as Error).message));
    stopped++;
  }
  await db.siteSharedValue.createMany({ data: [{ key: ERASED_KEY, value: { erased: gone.length, found: people.length, stopped }, at: deps.now?.() ?? new Date() }], skipDuplicates: true });
  console.log(`[site-klaviyo] erased accounts: ${gone.length}, in Klaviyo ${people.length}, unsubscribed ${stopped}`);
}

const UNSUB_MAX = 100; // Klaviyo's limit of profiles in one bulk unsubscribe call
const CLOSED_MAX = 200; // closed accounts queued per pass, so a big batch never holds up new sign-ups

/**
 * A closed account gets no more marketing (Dec 28 2026: 580 accounts closed that day were still on the lists). Closing doesn't touch the
 * consent row, so opt out and queue the ones whose last sync was before the account closed; the sync below then tells Klaviyo.
 * Runs once per account: the sync moves syncedAt past closedAt. Erased accounts were marked synced after closing. A reopened account
 * stays opted out until the customer signs up again.
 */
export async function queueClosedAccounts(db: PrismaClient) {
  return db.$executeRaw`
    WITH q AS (
      SELECT m."customerId" AS id, c."closedAt" AS at FROM "SiteMarketing" m JOIN "SiteCustomer" c ON c."id" = m."customerId"
      WHERE c."closedAt" IS NOT NULL AND m."syncedAt" < c."closedAt" ORDER BY c."closedAt" LIMIT ${CLOSED_MAX}
    )
    UPDATE "SiteMarketing" m SET "syncedAt" = NULL,
      "emailSource" = CASE WHEN m."emailOptInAt" > COALESCE(m."emailOptOutAt", '-infinity') THEN 'closed' ELSE m."emailSource" END,
      "emailOptOutAt" = CASE WHEN m."emailOptInAt" > COALESCE(m."emailOptOutAt", '-infinity') THEN q.at ELSE m."emailOptOutAt" END,
      "smsSource" = CASE WHEN GREATEST(m."smsConfirmedAt", m."smsRequestedAt") > COALESCE(m."smsOptOutAt", '-infinity') THEN 'closed' ELSE m."smsSource" END,
      "smsOptOutAt" = CASE WHEN GREATEST(m."smsConfirmedAt", m."smsRequestedAt") > COALESCE(m."smsOptOutAt", '-infinity') THEN q.at ELSE m."smsOptOutAt" END
    FROM q WHERE m."customerId" = q.id`;
}

/** Pushes changed consent rows (syncedAt null) to Klaviyo, then marks them synced. */
export async function syncConsent(deps: KlaviyoDeps, cfg: Config, limit = 500) {
  const now = deps.now?.() ?? new Date();
  const rows = await deps.db.siteMarketing.findMany({ where: { syncedAt: null }, orderBy: { updatedAt: "asc" }, take: limit });
  if (!rows.length) return { synced: 0 };
  const customers = new Map((await deps.db.siteCustomer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } } })).map((c) => [c.id, c]));
  const subEmail: object[] = [], subSms: object[] = [], unsubEmail: object[] = [], unsubSms: object[] = [];
  const done: string[] = [];
  for (const m of rows) {
    const c = customers.get(m.customerId);
    done.push(m.customerId);
    if (!c || c.signupMethod === "demo") continue;
    const base = { email: c.email };
    // No consented_at: Klaviyo rejects it unless historical_import is true, and live signups use "now" anyway.
    if (emailOn(m) && !c.closedAt)
      subEmail.push({ type: "profile", attributes: { ...base, subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } } } });
    else if (m.emailOptOutAt || c.closedAt) unsubEmail.push({ type: "profile", attributes: { ...base, subscriptions: { email: { marketing: { consent: "UNSUBSCRIBED" } } } } });
    if (cfg.smsListId && m.smsPhone && !isTestPhone(m.smsPhone) && textableNumber(m.smsPhone)) {
      const phone = { ...base, phone_number: m.smsPhone };
      // Requested numbers are subscribed too (Dec 10 2026, text line approved): the Text list is single
      // opt-in (Trevor, Dec 10 2026), so they join right away; pollSmsConfirmations() then records smsConfirmedAt.
      if ((smsOn(m) || smsRequested(m)) && !c.closedAt)
        subSms.push({ type: "profile", attributes: { ...phone, subscriptions: { sms: { marketing: { consent: "SUBSCRIBED" } } } } });
      else if (m.smsOptOutAt || c.closedAt) unsubSms.push({ type: "profile", attributes: { ...phone, subscriptions: { sms: { marketing: { consent: "UNSUBSCRIBED" } } } } });
    }
  }
  const job = (type: string, profiles: object[], listId: string | null) => ({
    data: {
      type,
      attributes: { ...(type.includes("create") ? { custom_source: "cardbit.com", historical_import: false } : {}), profiles: { data: profiles } },
      ...(listId ? { relationships: { list: { data: { type: "list", id: listId } } } } : {}),
    },
  });
  if (subEmail.length) await call(deps, cfg, "POST", "/profile-subscription-bulk-create-jobs", job("profile-subscription-bulk-create-job", subEmail, cfg.emailListId));
  if (subSms.length) await subscribeBulk(deps, cfg, job("profile-subscription-bulk-create-job", subSms, cfg.smsListId));
  // Opt-outs unsubscribe the channel account-wide (no list), so no Cardbit marketing reaches them.
  for (let i = 0; i < unsubEmail.length; i += UNSUB_MAX)
    await call(deps, cfg, "POST", "/profile-subscription-bulk-delete-jobs", job("profile-subscription-bulk-delete-job", unsubEmail.slice(i, i + UNSUB_MAX), null));
  for (let i = 0; i < unsubSms.length; i += UNSUB_MAX)
    await bulkJob(deps, cfg, "/profile-subscription-bulk-delete-jobs", job("profile-subscription-bulk-delete-job", unsubSms.slice(i, i + UNSUB_MAX), null));
  // Only rows not changed again while we were sending.
  await deps.db.siteMarketing.updateMany({ where: { customerId: { in: done }, syncedAt: null, updatedAt: { lte: rows.reduce((a, r) => (r.updatedAt > a ? r.updatedAt : a), rows[0].updatedAt) } }, data: { syncedAt: now } });
  return { synced: done.length, subscribed: subEmail.length + subSms.length, unsubscribed: unsubEmail.length + unsubSms.length };
}

// ---- waitlist ----------------------------------------------------------------------------------

/** Coming-soon signups: profile properties (Founding Collector), then email consent on the waitlist list.
 *  Text consent goes to Klaviyo only once KLAVIYO_SMS_LIST_ID is set (the sender is still in carrier review). */
export async function syncWaitlist(deps: KlaviyoDeps, cfg: Config, limit = 100) {
  const now = deps.now?.() ?? new Date();
  const rows = await deps.db.siteWaitlist.findMany({ where: { syncedAt: null }, orderBy: { updatedAt: "asc" }, take: limit });
  if (!rows.length) return { synced: 0, texts: await syncWaitlistTexts(deps, cfg, limit) };
  const profiles = rows.map((r) => ({
    type: "profile",
    attributes: {
      email: r.email,
      properties: {
        cardbit_waitlist: true,
        founding_collector: true,
        founding_bonus_cardbits: 1000,
        waitlist_joined_at: r.createdAt.toISOString(),
        waitlist_text_consent: !!r.smsConsentAt,
        ...(r.source && typeof r.source === "object" ? Object.fromEntries(Object.entries(r.source as Record<string, string>).filter(([k]) => k.startsWith("utm_")).map(([k, v]) => ["waitlist_" + k, v])) : {}),
      },
    },
  }));
  await call(deps, cfg, "POST", "/profile-bulk-import-jobs", { data: { type: "profile-bulk-import-job", attributes: { profiles: { data: profiles } } } });
  const sub = (list: string | null, items: object[]) => ({
    data: {
      type: "profile-subscription-bulk-create-job",
      attributes: { custom_source: "cardbit.com waitlist", historical_import: false, profiles: { data: items } },
      ...(list ? { relationships: { list: { data: { type: "list", id: list } } } } : {}),
    },
  });
  await call(deps, cfg, "POST", "/profile-subscription-bulk-create-jobs", sub(cfg.waitlistListId, rows.map((r) => ({
    type: "profile", attributes: { email: r.email, subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } } },
  }))));
  const newest = rows.reduce((a, r) => (r.updatedAt > a ? r.updatedAt : a), rows[0].updatedAt);
  await deps.db.siteWaitlist.updateMany({ where: { id: { in: rows.map((r) => r.id) }, syncedAt: null, updatedAt: { lte: newest } }, data: { syncedAt: now } });
  return { synced: rows.length, texts: await syncWaitlistTexts(deps, cfg, limit) };
}

/** Text consent from the waitlist. Waits (rows stay smsSyncedAt null) until KLAVIYO_SMS_LIST_ID is set. */
async function syncWaitlistTexts(deps: KlaviyoDeps, cfg: Config, limit: number) {
  if (!cfg.smsListId) return 0;
  const now = deps.now?.() ?? new Date();
  const pending = await deps.db.siteWaitlist.findMany({ where: { smsSyncedAt: null, phone: { not: null }, smsConsentAt: { not: null } }, orderBy: { updatedAt: "asc" }, take: limit });
  if (!pending.length) return 0;
  // A phone already in SiteMarketing (account created; adoptWaitlist copied it) goes through syncConsent and
  // the YES poll instead, so the person never gets two confirmation prompts.
  const owned = new Set((await deps.db.siteMarketing.findMany({ where: { smsPhone: { in: pending.map((r) => r.phone!) } }, select: { smsPhone: true } })).map((m) => m.smsPhone));
  // Numbers Klaviyo can't text (outside US/Canada) are marked done too, so they don't hold up the queue.
  const skip = pending.filter((r) => r.customerId || owned.has(r.phone) || !textableNumber(r.phone!));
  if (skip.length) await deps.db.siteWaitlist.updateMany({ where: { id: { in: skip.map((r) => r.id) } }, data: { smsSyncedAt: now } });
  const rows = pending.filter((r) => !skip.includes(r));
  if (!rows.length) return 0;
  await subscribeBulk(deps, cfg, {
    data: {
      type: "profile-subscription-bulk-create-job",
      attributes: {
        custom_source: "cardbit.com waitlist", historical_import: false,
        profiles: { data: rows.map((r) => ({ type: "profile", attributes: { email: r.email, phone_number: r.phone, subscriptions: { sms: { marketing: { consent: "SUBSCRIBED" } } } } })) },
      },
      relationships: { list: { data: { type: "list", id: cfg.smsListId } } },
    },
  });
  await deps.db.siteWaitlist.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { smsSyncedAt: now } });
  return rows.length;
}

// ---- event outbox ----------------------------------------------------------------------------

type NewEvent = { dedupeKey: string; customerId: string; metric: string; properties: Record<string, unknown>; value?: number | null; time: Date };

/** Customers allowed to receive marketing events: email or confirmed text consent, account open, not demo. */
async function marketable(db: PrismaClient, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set<string>();
  const [rows, customers] = await Promise.all([
    db.siteMarketing.findMany({ where: { customerId: { in: unique } } }),
    db.siteCustomer.findMany({ where: { id: { in: unique }, closedAt: null, frozenAt: null }, select: { id: true, signupMethod: true } }),
  ]);
  const open = new Set(customers.filter((c) => c.signupMethod !== "demo").map((c) => c.id));
  return new Set(rows.filter((m) => open.has(m.customerId) && (emailOn(m) || smsOn(m))).map((m) => m.customerId));
}

async function insert(db: PrismaClient, events: NewEvent[]) {
  if (!events.length) return 0;
  const ok = await marketable(db, events.map((e) => e.customerId));
  const data = events
    .filter((e) => ok.has(e.customerId))
    .map((e) => ({ dedupeKey: e.dedupeKey.slice(0, 190), customerId: e.customerId, metric: e.metric, properties: e.properties as object, value: e.value ?? null, time: e.time }));
  if (!data.length) return 0;
  return (await db.siteKlaviyoEvent.createMany({ data, skipDuplicates: true })).count;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const singleKeyOf = (printingKey: string, condition: string) =>
  "s_" + createHash("sha256").update(`${printingKey}|${condition}`).digest("hex").slice(0, 20);
/** A slab for sale has its own page (saleKey in store.server.ts). */
const slabKeyOf = (id: string) => "s_" + createHash("sha256").update(`slab|${id}`).digest("hex").slice(0, 20);
const cardProps = (origin: string, c: { printingKey: string; condition: string; title: string; name: string; setName: string; number: string; finish: string; language: string; image: string | null }) => ({
  item_type: "single",
  item_name: c.title || c.name,
  item_url: `${origin}/shop/${singleKeyOf(c.printingKey, c.condition)}`,
  item_image_url: c.image,
  printing_key: c.printingKey,
  set_name: c.setName,
  number: c.number,
  printing_display: c.finish,
  finish_display: c.finish,
  language_display: c.language,
  condition_display: c.condition,
});
const packProps = (origin: string, p: { id: string; title: string }) => ({
  item_type: "pack",
  item_name: p.title,
  edition_name: p.title,
  // The R05 template switches pack art on mystery | booster | gold | japanese | wildcard | chase | collector | bit.
  edition_key: ["mystery", "booster", "gold", "japanese", "wildcard", "grail", "chase", "collector", "bit"].find((k) => p.title.toLowerCase().includes(k)) ?? p.id,
  pack_id: p.id,
  item_url: `${origin}/packs/${p.id}`,
  item_image_url: null,
});

/** Called from the store when a pack or single purchase fails for lack of Cardbits (R02). */
export async function noteShortfall(db: PrismaClient, customer: Pick<SiteCustomer, "id">, action: { action: string; id?: string | null }, env: Env = process.env, now = new Date()) {
  const cfg = klaviyoConfig(env);
  if (!cfg || !action.id) return 0;
  const base = { topup_url: `${cfg.origin}/cardbits`, cart_url: `${cfg.origin}/cardbits` };
  let props: Record<string, unknown> | null = null;
  if (action.action === "open") {
    const p = await db.sitePack.findUnique({ where: { id: action.id }, select: { id: true, title: true, priceBits: true } });
    if (p) props = { ...packProps(cfg.origin, p), needed_cardbits: p.priceBits };
  } else if (action.action === "buy") {
    const forSale = await db.siteCopy.findMany({ where: { status: "FOR_SALE", demo: false, kind: { in: ["card", "slab"] } } });
    const c = forSale.find((x) => (x.kind === "slab" ? slabKeyOf(x.id) : singleKeyOf(x.printingKey, x.condition)) === action.id);
    if (c) props = c.kind === "slab" ? { ...cardProps(cfg.origin, c), item_url: `${cfg.origin}/shop/${action.id}`, condition_display: [c.grader, c.grade].filter(Boolean).join(" ") } : cardProps(cfg.origin, c);
  }
  if (!props) props = { item_type: action.action === "open" ? "pack" : "single", item_name: null, item_url: `${cfg.origin}/${action.action === "open" ? "packs" : "shop"}/${action.id}` };
  return insert(db, [{ dedupeKey: `shortfall:${customer.id}:${action.id}:${day(now)}`, customerId: customer.id, metric: METRICS.shortfall, properties: { ...base, ...props }, time: now }]);
}

/** Scans recent site activity and queues events. Idempotent: every event has a fixed dedupeKey. */
export async function collectEvents(deps: KlaviyoDeps, cfg: Config) {
  const db = deps.db;
  const now = deps.now?.() ?? new Date();
  const since = new Date(now.getTime() - LOOKBACK_MS);
  const events: NewEvent[] = [];
  const credited: { id: string; customerId: string; baseBits: number; bonusBits: number; cents: number; createdAt: Date; updatedAt: Date }[] = [];

  // Top-ups: started (R03/R04 trigger) and credited (their conversion filter).
  const topups = await db.siteTopup.findMany({ where: { createdAt: { gte: since }, kind: "CARDBITS" }, // gift card purchases aren't top-ups for the buyer
    select: { id: true, customerId: true, baseBits: true, bonusBits: true, cents: true, status: true, createdAt: true, updatedAt: true } });
  const offers = await topupOffers(db, topups.filter((t) => t.status === "PENDING"), cfg.origin);
  for (const t of topups) {
    const props = { cardbits: t.baseBits + t.bonusBits, base_cardbits: t.baseBits, bonus_cardbits: t.bonusBits, amount_display: `$${(t.cents / 100).toFixed(2)}`, checkout_url: `${cfg.origin}/cardbits`, topup_id: t.id,
      ...(offers.get(t.id) ?? noOffer(cfg.origin)) };
    events.push({ dedupeKey: `topup-started:${t.id}`, customerId: t.customerId, metric: METRICS.topupStarted, properties: props, value: t.cents / 100, time: t.createdAt });
    if (t.status !== "PENDING") credited.push(t);
  }
  // Credited top-ups carry the customer's top-up count (this one included) and Pack Pass status, so the
  // Pack Pass invite flow can trigger on the 3rd top-up of a non-member.
  if (credited.length) {
    const ids = [...new Set(credited.map((t) => t.customerId))];
    const [history, subs] = await Promise.all([
      db.siteTopup.findMany({ where: { customerId: { in: ids }, kind: "CARDBITS", status: { not: "PENDING" } }, select: { id: true, customerId: true, createdAt: true } }),
      db.siteSubscription.findMany({ where: { customerId: { in: ids }, status: { in: ["ACTIVE", "PAST_DUE"] }, OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }] }, select: { customerId: true, tier: true } }),
    ]);
    const pass = new Map(subs.map((s) => [s.customerId, s.tier]));
    for (const t of credited) {
      const count = history.filter((h) => h.customerId === t.customerId && (h.createdAt < t.createdAt || (h.createdAt.getTime() === t.createdAt.getTime() && h.id <= t.id))).length;
      const props = {
        cardbits: t.baseBits + t.bonusBits, base_cardbits: t.baseBits, bonus_cardbits: t.bonusBits, amount_display: `$${(t.cents / 100).toFixed(2)}`, checkout_url: `${cfg.origin}/cardbits`, topup_id: t.id,
        topup_count: count, pack_pass_active: pass.has(t.customerId), pack_pass_tier: pass.get(t.customerId) ?? null, pass_url: `${cfg.origin}/pass`,
      };
      events.push({ dedupeKey: `topup-credited:${t.id}`, customerId: t.customerId, metric: METRICS.toppedUp, properties: props, value: t.cents / 100, time: t.updatedAt });
    }
  }

  // New accounts (30-day window so it backfills once and still catches consent that arrives after signup;
  // the dedupe key sends each account once).
  const joined = await db.siteCustomer.findMany({ where: { createdAt: { gte: new Date(now.getTime() - CREATED_LOOKBACK_MS) }, closedAt: null }, select: { id: true, signupMethod: true, createdAt: true } });
  for (const c of joined)
    if (c.signupMethod !== "demo")
      events.push({ dedupeKey: `created:${c.id}`, customerId: c.id, metric: METRICS.created, properties: { signup_method: c.signupMethod ?? null }, time: c.createdAt });

  // Pack Pass started (suppresses the Pack Pass invite).
  const passStarts = await db.siteSubscription.findMany({ where: { status: "ACTIVE", createdAt: { gte: since } }, select: { id: true, customerId: true, tier: true, createdAt: true } });
  for (const s of passStarts)
    events.push({ dedupeKey: `pass-started:${s.id}`, customerId: s.customerId, metric: METRICS.passStarted, properties: { tier: s.tier, pass_url: `${cfg.origin}/pass` }, time: s.createdAt });

  // Pack openings (paid only).
  const openings = await db.siteOpening.findMany({ where: { createdAt: { gte: since }, demo: false }, select: { id: true, customerId: true, packId: true, priceBits: true, createdAt: true, sealed: true, revealedAt: true, reversedAt: true } });
  const packIds = new Set(openings.map((o) => o.packId));

  // Manual restocks going live (hourly automatic buyback restocks are skipped so nobody gets an email every hour).
  const restocks = await db.siteRestock.findMany({ where: { status: "LIVE", auto: false, liveAt: { gte: since }, OR: [{ note: null }, { note: { not: "Fresh Shuffle" } }] }, select: { id: true, packId: true, version: true, liveAt: true } });
  for (const r of restocks) packIds.add(r.packId);

  // Browse: signed-in page views of a pack or a single.
  const views = await db.sitePageView.findMany({ where: { createdAt: { gte: since }, OR: [{ path: { startsWith: "/packs/" } }, { path: { startsWith: "/shop/" } }] }, select: { visitId: true, path: true, createdAt: true } });
  const visits = views.length ? await db.siteVisit.findMany({ where: { id: { in: [...new Set(views.map((v) => v.visitId))] }, customerId: { not: null }, staff: false }, select: { id: true, customerId: true } }) : [];
  const visitCustomer = new Map(visits.map((v) => [v.id, v.customerId!]));
  for (const v of views) if (v.path.startsWith("/packs/")) packIds.add(v.path.split("/")[2] || "");

  const packs = new Map((await db.sitePack.findMany({ where: { id: { in: [...packIds].filter(Boolean) } }, select: { id: true, title: true, active: true } })).map((p) => [p.id, p]));
  // Each opening carries its best pull (name + picture, never a value) so emails can show "the card you pulled"
  // (free Welcome Pack follow-up, Dec 11 2026). welcome = the free Welcome Pack (0 Cardbits).
  const pulled = openings.length
    ? await db.siteCopy.findMany({ where: { openingId: { in: openings.map((o) => o.id) }, demo: false }, select: { openingId: true, pulledTier: true, retailBits: true, title: true, name: true, setName: true, image: true, tcgplayerId: true } })
    : [];
  const rank = (t: string | null) => { const i = PULL_TIERS.indexOf(t ?? ""); return i < 0 ? PULL_TIERS.length : i; };
  const bestPull = new Map<string, (typeof pulled)[number]>();
  for (const c of pulled) {
    const b = c.openingId ? bestPull.get(c.openingId) : undefined;
    if (c.openingId && (!b || rank(c.pulledTier) < rank(b.pulledTier) || (rank(c.pulledTier) === rank(b.pulledTier) && (c.retailBits ?? 0) > (b.retailBits ?? 0)))) bestPull.set(c.openingId, c);
  }
  for (const o of openings) {
    const p = packs.get(o.packId);
    // Never name a card the collector hasn't seen yet (a saved, unrevealed pack) or one staff reversed (Dec 11 2026 fix).
    const top = o.reversedAt || (o.sealed && !o.revealedAt) ? undefined : bestPull.get(o.id);
    const pull = top ? { pulled_card_name: top.title || top.name, pulled_card_set: top.setName, pulled_card_image: cardImage(top), pulled_card_tier: top.pulledTier } : {};
    events.push({ dedupeKey: `opened:${o.id}`, customerId: o.customerId, metric: METRICS.opened, properties: { ...(p ? packProps(cfg.origin, p) : { edition_key: o.packId }), cardbits: o.priceBits, welcome: o.priceBits === 0, ...pull }, time: o.createdAt });
  }

  const shopViews = views.filter((v) => v.path.startsWith("/shop/") && visitCustomer.has(v.visitId));
  const singles = new Map<string, Parameters<typeof cardProps>[1]>();
  if (shopViews.length) {
    const forSale = await db.siteCopy.findMany({ where: { status: "FOR_SALE", demo: false, kind: "card" }, select: { printingKey: true, condition: true, title: true, name: true, setName: true, number: true, finish: true, language: true, image: true } });
    for (const c of forSale) singles.set(singleKeyOf(c.printingKey, c.condition), c);
  }
  for (const v of views) {
    const customerId = visitCustomer.get(v.visitId);
    if (!customerId) continue;
    const [, kind, id] = v.path.split("/");
    if (!id) continue;
    let props: Record<string, unknown> | null = null;
    if (kind === "packs") {
      const p = packs.get(id);
      if (p?.active) props = packProps(cfg.origin, p);
    } else {
      const c = singles.get(id);
      if (c) props = cardProps(cfg.origin, c);
    }
    if (props) events.push({ dedupeKey: `viewed:${customerId}:${kind}:${id}:${day(v.createdAt)}`, customerId, metric: METRICS.viewed, properties: props, time: v.createdAt });
  }

  // R05: a manual restock went live → everyone who opened that pack before. A Fresh Shuffle (every few days, all
  // packs) is not a restock email (Dec 7 2026).
  for (const r of cfg.restockEvents ? restocks : []) {
    const p = packs.get(r.packId);
    if (!p?.active) continue;
    const openers = await db.siteOpening.findMany({ where: { packId: r.packId, demo: false }, distinct: ["customerId"], select: { customerId: true } });
    for (const o of openers)
      events.push({ dedupeKey: `restocked:${r.id}:${o.customerId}`, customerId: o.customerId, metric: METRICS.restocked, properties: { ...packProps(cfg.origin, p), restock_version: r.version }, time: r.liveAt! });
  }

  // R06: a printing on someone's Wants list was listed for sale.
  const listed = await db.siteCopyEvent.findMany({ where: { toStatus: "FOR_SALE", createdAt: { gte: since } }, select: { copyId: true, createdAt: true } });
  if (listed.length) {
    const copies = await db.siteCopy.findMany({ where: { id: { in: [...new Set(listed.map((l) => l.copyId))] }, status: "FOR_SALE", restockId: null, demo: false, kind: "card" } });
    const byPrinting = new Map<string, (typeof copies)[number]>();
    for (const c of copies) if (!byPrinting.has(c.printingKey)) byPrinting.set(c.printingKey, c);
    const at = new Map(listed.map((l) => [l.copyId, l.createdAt]));
    if (byPrinting.size) {
      const wants = await db.siteWant.findMany({ where: { cardKey: { in: [...byPrinting.keys()] } } });
      for (const w of wants) {
        const c = byPrinting.get(w.cardKey)!;
        const t = at.get(c.id) ?? now;
        events.push({ dedupeKey: `want-instock:${w.customerId}:${w.cardKey}:${day(t)}`, customerId: w.customerId, metric: METRICS.backInStock, properties: cardProps(cfg.origin, c), time: t });
      }
    }
  }

  events.push(...(await lowBalanceEvents(db, cfg, now, since)), ...(await hitWaitingEvents(db, cfg, now)));

  // Delivered shipments (trigger for the Trustpilot review email flow). Same event for every delivery.
  const delivered = await db.siteShipment.findMany({ where: { status: "DELIVERED", deliveredAt: { gte: since } }, select: { id: true, customerId: true, cardCount: true, deliveredAt: true } });
  const reviewUrl = trustpilotConfig(deps.env).reviewUrl;
  for (const s of delivered)
    events.push({ dedupeKey: `delivered:${s.id}`, customerId: s.customerId, metric: METRICS.delivered, properties: { shipment_id: s.id, card_count: s.cardCount, review_url: reviewUrl, shipment_url: `${cfg.origin}/shipments/${s.id}` }, time: s.deliveredAt! });

  return insert(db, events);
}

/** Low balance: the last paid opening was 1h+ ago (so nobody is mid-session) and the wallet is now below the
 *  cheapest pack on sale. Once per last opening; the Klaviyo flow limits how often anyone gets the email. */
async function lowBalanceEvents(db: PrismaClient, cfg: Config, now: Date, since: Date): Promise<NewEvent[]> {
  const settled = new Date(now.getTime() - 3600_000);
  const recent = await db.siteOpening.findMany({
    where: { createdAt: { gte: since }, demo: false, priceBits: { gt: 0 }, reversedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, customerId: true, createdAt: true },
  });
  const last = new Map<string, (typeof recent)[number]>();
  for (const o of recent) if (!last.has(o.customerId)) last.set(o.customerId, o);
  const due = [...last.values()].filter((o) => o.createdAt <= settled);
  if (!due.length) return [];
  const onSale = await db.sitePack.findMany({
    where: { active: true, kind: "pack", priceBits: { gt: 0 }, OR: [{ limitedUntil: null }, { limitedUntil: { gt: now } }] },
    orderBy: [{ priceBits: "asc" }, { sortOrder: "asc" }],
    select: { id: true, title: true, priceBits: true },
  });
  const cheapest = onSale[0];
  if (!cheapest) return [];
  const ids = due.map((o) => o.customerId);
  const [wallets, payers] = await Promise.all([
    db.siteWallet.findMany({ where: { customerId: { in: ids } }, select: { customerId: true, balance: true } }),
    db.siteTopup.findMany({ where: { customerId: { in: ids }, kind: "CARDBITS", status: { not: "PENDING" } }, distinct: ["customerId"], select: { customerId: true } }),
  ]);
  const balance = new Map(wallets.map((w) => [w.customerId, w.balance]));
  const paid = new Set(payers.map((p) => p.customerId));
  return due
    .filter((o) => (balance.get(o.customerId) ?? 0) < cheapest.priceBits)
    .map((o) => ({
      dedupeKey: `low-balance:${o.customerId}:${o.id}`,
      customerId: o.customerId,
      metric: METRICS.lowBalance,
      properties: {
        balance: balance.get(o.customerId) ?? 0,
        cheapest_pack_cardbits: cheapest.priceBits,
        cheapest_pack_name: cheapest.title,
        cheapest_pack_url: `${cfg.origin}/packs/${cheapest.id}`,
        has_topped_up: paid.has(o.customerId),
        topup_url: `${cfg.origin}/cardbits`,
      },
      time: now,
    }));
}

/** Ship Your Hit: an Epic or Legendary pull still held in the Vault 24-72h after its opening. One event per
 *  opening (its best card). No card values in the properties: values are never shown in emails. */
async function hitWaitingEvents(db: PrismaClient, cfg: Config, now: Date): Promise<NewEvent[]> {
  const openings = await db.siteOpening.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - 72 * 3600_000), lte: new Date(now.getTime() - 24 * 3600_000) }, demo: false, reversedAt: null },
    select: { id: true, customerId: true },
  });
  if (!openings.length) return [];
  const opener = new Map(openings.map((o) => [o.id, o.customerId]));
  const copies = await db.siteCopy.findMany({
    where: { openingId: { in: [...opener.keys()] }, status: "VAULTED", demo: false, pulledTier: { in: HIT_TIERS } },
    select: { id: true, openingId: true, ownerId: true, pulledTier: true, retailBits: true, printingKey: true, condition: true, title: true, name: true, setName: true, number: true, finish: true, language: true, image: true },
  });
  // Still held by the person who pulled it (not traded away).
  const mine = copies.filter((c) => c.openingId && c.ownerId && c.ownerId === opener.get(c.openingId));
  const better = (a: (typeof mine)[number], b: (typeof mine)[number]) =>
    HIT_TIERS.indexOf(a.pulledTier!) - HIT_TIERS.indexOf(b.pulledTier!) || (b.retailBits ?? 0) - (a.retailBits ?? 0);
  const best = new Map<string, (typeof mine)[number]>();
  for (const c of [...mine].sort(better)) if (!best.has(c.openingId!)) best.set(c.openingId!, c);
  const held = new Map<string, number>();
  for (const c of mine) held.set(c.ownerId!, (held.get(c.ownerId!) ?? 0) + 1);
  return [...best.values()].map((c) => ({
    dedupeKey: `hit-waiting:${c.openingId}`,
    customerId: c.ownerId!,
    metric: METRICS.hitWaiting,
    properties: {
      ...cardProps(cfg.origin, c),
      item_type: "vault_card",
      item_url: `${cfg.origin}/vault`,
      tier: c.pulledTier,
      hits_held: held.get(c.ownerId!) ?? 1,
      vault_url: `${cfg.origin}/vault`,
      ship_url: `${cfg.origin}/ship-together`,
    },
    time: now,
  }));
}

/** Rows marked per statement, and how long one pass may spend marking. One UPDATE over ~700,000 backed-up rows took
 *  over a minute and was rolled back whenever a deploy restarted app-site (Dec 11 2026: several deploys an hour), so
 *  the skip runs in small committed batches and a cut-off pass simply continues next time. */
const STALE_BATCH = 5000;
const STALE_BUDGET_MS = 90_000;

/** Marks open flow triggers older than STALE_TRIGGER_MS (and every restock event while they are off) SKIPPED. */
async function skipStale(db: PrismaClient, cfg: Config, now: Date) {
  const cut = new Date(now.getTime() - STALE_TRIGGER_MS);
  // Restock events while KLAVIYO_RESTOCK_EVENTS is off are skipped whatever their age. "" matches no metric.
  const always = cfg.restockEvents ? [""] : [METRICS.restocked];
  const started = Date.now();
  let total = 0;
  for (;;) {
    const n = await db.$executeRaw`
      UPDATE "SiteKlaviyoEvent" SET "status" = 'SKIPPED', "error" = 'stale trigger (not sent late)'
      WHERE "id" IN (
        SELECT "id" FROM "SiteKlaviyoEvent"
        WHERE "status" IN ('PENDING', 'FAILED')
          AND (("metric" IN (${Prisma.join(TRIGGER_METRICS)}) AND "time" < ${cut}) OR "metric" IN (${Prisma.join(always)}))
        LIMIT ${STALE_BATCH}
      )`;
    total += n;
    if (n < STALE_BATCH || Date.now() - started > STALE_BUDGET_MS) return total;
  }
}

/** Sends queued events (oldest first). 429/5xx retry with backoff; other 4xx are rejected. */
export async function sendEvents(deps: KlaviyoDeps, cfg: Config, limit = SEND_LIMIT) {
  const db = deps.db;
  const now = deps.now?.() ?? new Date();
  const open = { status: { in: ["PENDING", "FAILED"] as ("PENDING" | "FAILED")[] } };
  const stale = { count: await skipStale(db, cfg, now) };
  const rows = await db.siteKlaviyoEvent.findMany({ where: { ...open, nextAt: { lte: now } }, orderBy: { createdAt: "asc" }, take: limit });
  if (!rows.length) return { sent: 0, failed: 0, stale: stale.count };
  const customers = new Map((await db.siteCustomer.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.customerId))] } } })).map((c) => [c.id, c]));
  const ok = await marketable(db, rows.map((r) => r.customerId));
  let sent = 0, failed = 0;
  const sendOne = async (r: (typeof rows)[number]) => {
    const c = customers.get(r.customerId);
    if (!c || !ok.has(r.customerId)) {
      await db.siteKlaviyoEvent.update({ where: { id: r.id }, data: { status: "SKIPPED", error: "no marketing consent" } });
      return;
    }
    const claim = await db.siteKlaviyoEvent.updateMany({ where: { id: r.id, attempts: r.attempts, status: r.status }, data: { attempts: { increment: 1 } } });
    if (claim.count !== 1) return;
    const firstName = (c.name || "").trim().split(/\s+/)[0] || undefined;
    try {
      await call(deps, cfg, "POST", "/events", {
        data: {
          type: "event",
          attributes: {
            properties: r.properties,
            time: r.time.toISOString(),
            unique_id: r.dedupeKey,
            ...(r.value != null ? { value: r.value, value_currency: "USD" } : {}),
            metric: { data: { type: "metric", attributes: { name: r.metric } } },
            profile: { data: { type: "profile", attributes: { email: c.email, external_id: c.id, ...(firstName ? { first_name: firstName } : {}) } } },
          },
        },
      });
      await db.siteKlaviyoEvent.update({ where: { id: r.id }, data: { status: "SENT", sentAt: new Date(), error: null } });
      sent++;
    } catch (e) {
      const status = e instanceof KlaviyoHttpError ? e.status : 0;
      const retry = (status === 0 || status === 429 || status >= 500) && r.attempts + 1 < MAX_ATTEMPTS;
      await db.siteKlaviyoEvent.update({
        where: { id: r.id },
        data: { status: retry ? "FAILED" : "REJECTED", error: (e as Error).message.slice(0, 500), nextAt: new Date(now.getTime() + 2 ** (r.attempts + 1) * 60_000) },
      });
      failed++;
    }
  };
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, rows.length) }, async () => {
    while (next < rows.length) await sendOne(rows[next++]);
  }));
  return { sent, failed, stale: stale.count };
}

// ---- audience size (Dec 5 2026) ---------------------------------------------------------------
// Trevor: "show the active subscribers in Card Broker". Klaviyo is the only place that knows who can still get
// Cardbit marketing (unsubscribe links, spam complaints and bounces happen there), so Card Broker shows Klaviyo's
// own answer. The site key has profiles read access (not segments), so this pages through the profiles with their
// subscriptions and counts can_receive_email_marketing / can_receive_sms_marketing. Read-only, cached 10 minutes.

export type KlaviyoAudience = { email: number | null; sms: number | null; at: string };
const AUDIENCE_TTL_MS = 10 * 60_000;
const AUDIENCE_CLAIM_MS = 3 * 60_000; // a count that hasn't finished in 3 minutes may be taken over
const AUDIENCE_MAX_PAGES = 500; // 50,000 profiles
const AUDIENCE_KEY = "klaviyo-audience";
let audienceRun: Promise<KlaviyoAudience | null> | null = null;

type ProfilePage = {
  data?: { attributes?: { subscriptions?: { email?: { marketing?: { can_receive_email_marketing?: boolean } }; sms?: { marketing?: { can_receive_sms_marketing?: boolean } } } } }[];
  links?: { next?: string | null };
};

/**
 * Klaviyo's active email / text subscriber counts. The last count lives in SiteSharedValue so every app-site copy
 * shows the same number; one copy at a time recounts (claimedAt) when it is over 10 minutes old, in the background.
 * Only the very first ask (no count saved yet) waits, and at most waitMs.
 */
export async function klaviyoAudience(deps: Omit<KlaviyoDeps, "db"> & { db?: PrismaClient; waitMs?: number }): Promise<KlaviyoAudience | null> {
  const cfg = klaviyoConfig(deps.env);
  if (!cfg || !deps.db) return null;
  const db = deps.db;
  const nowD = deps.now?.() ?? new Date();
  const row = await db.siteSharedValue.findUnique({ where: { key: AUDIENCE_KEY } });
  const saved = row?.value && row.at ? ({ ...(row.value as { email: number | null; sms: number | null }), at: row.at.toISOString() } as KlaviyoAudience) : null;
  if (saved && nowD.getTime() - row!.at!.getTime() < AUDIENCE_TTL_MS) return saved;
  if (!audienceRun) {
    // Claim the recount so the other copies keep serving the saved number instead of all counting at once.
    await db.siteSharedValue.createMany({ data: [{ key: AUDIENCE_KEY }], skipDuplicates: true });
    const claimed = await db.siteSharedValue.updateMany({
      where: { key: AUDIENCE_KEY, OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(nowD.getTime() - AUDIENCE_CLAIM_MS) } }] },
      data: { claimedAt: nowD },
    });
    if (claimed.count) {
      audienceRun = countAudience(deps as KlaviyoDeps, cfg, nowD)
        .then(async (value) => {
          await db.siteSharedValue.update({
            where: { key: AUDIENCE_KEY },
            data: value ? { value: { email: value.email, sms: value.sms }, at: new Date(value.at), claimedAt: null } : { claimedAt: null },
          });
          return value;
        })
        .catch((e) => {
          console.error("[site-klaviyo] audience save failed", (e as Error).message);
          return null;
        })
        .finally(() => {
          audienceRun = null;
        });
    }
  }
  if (saved) return saved;
  if (!audienceRun) return null;
  const waitMs = deps.waitMs ?? 4000;
  return Promise.race([audienceRun, new Promise<null>((r) => setTimeout(() => r(null), waitMs).unref?.())]);
}

async function countAudience(d: KlaviyoDeps, cfg: Config, now: Date): Promise<KlaviyoAudience | null> {
  try {
    const account = await verifyAccount(d, cfg);
    if (!account.ok) return null;
    let email = 0,
      sms = 0;
    let path: string | null = "/profiles?page%5Bsize%5D=100&additional-fields%5Bprofile%5D=subscriptions";
    for (let page = 0; path; page++) {
      if (page >= AUDIENCE_MAX_PAGES) throw new Error("too many profiles to count");
      let r: ProfilePage | null = null;
      for (let attempt = 0; ; attempt++) {
        try {
          r = await call(d, cfg, "GET", path);
          break;
        } catch (e) {
          if (!(e instanceof KlaviyoHttpError) || e.status !== 429 || attempt >= 3) throw e;
          await (d.sleep ?? sleep)(1100 + Math.floor(Math.random() * 1500));
        }
      }
      for (const p of r?.data ?? []) {
        const sub = p.attributes?.subscriptions;
        if (sub?.email?.marketing?.can_receive_email_marketing) email++;
        if (sub?.sms?.marketing?.can_receive_sms_marketing) sms++;
      }
      const next: string | null = r?.links?.next ?? null;
      path = next && next.startsWith(API) ? next.slice(API.length) : null;
    }
    return { email, sms, at: now.toISOString() };
  } catch (e) {
    console.error("[site-klaviyo] audience count failed", (e as Error).message);
    return null;
  }
}
export const resetKlaviyoAudience = () => {
  audienceRun = null;
};

// ---- text confirmations -----------------------------------------------------------------------

const SMS_BACKFILL_KEY = "klaviyo-sms-backfill";
const SMS_POLL_KEY = "klaviyo-sms-poll";
const SMS_POLL_MAX_PAGES = 50; // 5,000 newly joined numbers per pass

/**
 * Numbers collected before KLAVIYO_SMS_LIST_ID was set were already marked synced (for email), so they never reached
 * the text list. The first pass with the list set queues every unconfirmed number once, across all app-site copies.
 */
export async function queuePendingTexts(deps: KlaviyoDeps, cfg: Config) {
  if (!cfg.smsListId) return 0;
  const first = await deps.db.siteSharedValue.createMany({ data: [{ key: SMS_BACKFILL_KEY, value: { listId: cfg.smsListId }, at: deps.now?.() ?? new Date() }], skipDuplicates: true });
  if (!first.count) return 0;
  const r = await deps.db.siteMarketing.updateMany({
    where: { smsPhone: { not: null }, smsRequestedAt: { not: null }, smsConfirmedAt: null },
    data: { syncedAt: null },
  });
  return r.count;
}

/**
 * Records text confirmations: a number joins the Klaviyo text list only once it is confirmed (double opt-in: the
 * customer replied Y; single opt-in: right away). Reads list members who joined since the last pass and runs
 * confirmSms for matching unconfirmed numbers. confirmSms never pays the 300 twice (ledger key welcome:sms:<id>).
 */
export async function pollSmsConfirmations(deps: KlaviyoDeps, cfg: Config) {
  if (!cfg.smsListId) return { joined: 0, confirmed: 0 };
  const now = deps.now?.() ?? new Date();
  const mark = await deps.db.siteSharedValue.findUnique({ where: { key: SMS_POLL_KEY } });
  // 15 minutes of overlap so a member who joined while the last pass was paging isn't missed.
  const since = mark?.at ? new Date(mark.at.getTime() - 15 * 60_000) : new Date("2026-11-01T00:00:00Z");
  const filter = encodeURIComponent(`greater-than(joined_group_at,${since.toISOString()})`);
  let path: string | null = `/lists/${cfg.smsListId}/profiles?fields[profile]=phone_number&filter=${filter}&page[size]=100`;
  const phones = new Set<string>();
  let pages = 0;
  while (path && pages < SMS_POLL_MAX_PAGES) {
    const res: { data?: { attributes?: { phone_number?: string | null } }[]; links?: { next?: string | null } } = await call(deps, cfg, "GET", path);
    for (const p of res?.data ?? []) if (p?.attributes?.phone_number) phones.add(p.attributes.phone_number);
    const next = res?.links?.next;
    path = next ? next.replace(API, "") : null;
    pages++;
  }
  let confirmed = 0;
  if (phones.size) {
    const rows = await deps.db.siteMarketing.findMany({ where: { smsPhone: { in: [...phones] }, smsConfirmedAt: null } });
    for (const m of rows) {
      if (!smsRequested(m)) continue;
      await confirmSms(deps.db, m.customerId, m.smsPhone!, now);
      confirmed++;
    }
  }
  // Move the mark only after reading every page, so a capped pass picks up where it left off next time.
  if (!path) await deps.db.siteSharedValue.upsert({ where: { key: SMS_POLL_KEY }, create: { key: SMS_POLL_KEY, at: now }, update: { at: now } });
  return { joined: phones.size, confirmed };
}

/** One pass: account check, consent sync, collect, send. Safe to run any time; no-op without the key. */
export async function runKlaviyoSync(deps: KlaviyoDeps) {
  const cfg = klaviyoConfig(deps.env);
  if (!cfg) return { enabled: false as const };
  const account = await verifyAccount(deps, cfg);
  if (!account.ok) return { enabled: false as const, reason: "wrong_account", account: account.name };
  const queuedTexts = await queuePendingTexts(deps, cfg);
  await queueClosedAccounts(deps.db);
  const consent = await syncConsent(deps, cfg);
  const waitlist = await syncWaitlist(deps, cfg);
  const sms = await pollSmsConfirmations(deps, cfg);
  const queued = await collectEvents(deps, cfg);
  const sent = await sendEvents(deps, cfg);
  await unsubscribeErased(deps, cfg).catch((e) => console.error("[site-klaviyo] erased accounts not unsubscribed yet", (e as Error).message));
  return { enabled: true as const, queuedTexts, consent, waitlist, sms, queued, ...sent };
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;
/** Every 5 minutes on app-site in production when KLAVIYO_PRIVATE_KEY is set. KLAVIYO_SYNC=off stops it. */
export function startKlaviyoClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !klaviyoConfig()) return;
  const tick = () => {
    if (running) return;
    running = true;
    // One copy per 5-minute cycle (Dec 8 2026): each run rebuilds 48 hours of events, so 15 processes doing it was the
    // biggest CPU cost on app-site. The other copies skip the cycle.
    void onceAcrossCopies(db, "klaviyo-sync", 5 * 60_000, () => runKlaviyoSync({ db }))
      .catch((e) => console.error("[site-klaviyo] sync failed", (e as Error).message))
      .finally(() => {
        running = false;
      });
  };
  // Each copy starts at its own random point in the 5-minute cycle, so the copies don't all call Klaviyo in the
  // same second and get throttled.
  const start = setTimeout(() => {
    tick();
    timer = setInterval(tick, 5 * 60_000);
    timer.unref();
  }, Math.floor(Math.random() * 5 * 60_000));
  start.unref();
  timer = start as unknown as ReturnType<typeof setInterval>;
}
