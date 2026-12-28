// Free pack check (Trevor, Dec 28 2026): one person can open many accounts with a new email, phone and connection each
// time, so the one-per-person rules see different people. Two things they still share are checked when the free Welcome
// Pack is opened, and a match makes the pack wait for staff on /staff/review. Nothing else on the account changes.
//   same: many new accounts made with the same sign-up method and browser string in a short time.
//   pair: a sign-up method, browser and email provider that rarely go together for genuine collectors.
// Never holds staff or test accounts, trusted accounts, or anyone who has paid (Trevor, Dec 15 2026: checks must never
// block paying customers); paying while the pack waits lets it through.
//
// This repository is public, so the limits live only in the SITE_SIGNUP_WATCH_RULES setting. There are no built-in ones:
//   {"same":{"count":N,"minutes":N,"methods":["..."]},"pairs":[{"method":"...","browser":"...","domains":["..."]}]}
// SITE_SIGNUP_WATCH = off (default) | staff (matches are only listed for staff, every pack opens) | on (matches wait).
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { isTestEmail } from "../core/test-accounts.server";
import { mailerFromEnv, type Mailer } from "../email/mailer.server";
import { addNotice } from "../engage/notices.server";
import { hasFirstPurchase } from "./promos.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;

export type WatchMode = "off" | "staff" | "on";
export function signupWatchMode(env: Env = process.env): WatchMode {
  const v = (env.SITE_SIGNUP_WATCH ?? "").trim().toLowerCase();
  return v === "on" || v === "staff" ? v : "off";
}

type SameRule = { count: number; minutes: number; methods: string[] };
type PairRule = { method: string; browser: string; domains: string[] };
export type WatchRules = { same: SameRule | null; pairs: PairRule[] };

const words = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().toLowerCase()) : []);
const whole = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max ? v : null);

/** The rules from the setting. Anything missing or wrong is left out, so a typo never holds everyone. */
export function watchRules(env: Env = process.env): WatchRules {
  let raw: { same?: Record<string, unknown>; pairs?: unknown } | null = null;
  try { raw = JSON.parse(env.SITE_SIGNUP_WATCH_RULES || "null"); } catch { console.warn("[signup-watch] SITE_SIGNUP_WATCH_RULES is not valid JSON; no rules are used"); }
  const count = whole(raw?.same?.count, 2, 1000), minutes = whole(raw?.same?.minutes, 1, 7 * 1440), methods = words(raw?.same?.methods);
  const pairs = (Array.isArray(raw?.pairs) ? raw.pairs : []).flatMap((p: Record<string, unknown> | null) => {
    const method = words([p?.method])[0], browser = words([p?.browser])[0], domains = words(p?.domains);
    return method && browser && domains.length ? [{ method, browser, domains }] : [];
  });
  return { same: count && minutes && methods.length ? { count, minutes, methods } : null, pairs };
}

/** "Chrome 159 on Windows", for staff. */
export function browserLabel(ua: string) {
  const os = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "Unknown Device";
  const m = ([["FBAV", "Facebook App"], ["Instagram", "Instagram App"], ["Edg(?:A|iOS)?", "Edge"], ["OPR", "Opera"], ["SamsungBrowser", "Samsung Internet"], ["(?:Firefox|FxiOS)", "Firefox"], ["(?:Chrome|CriOS)", "Chrome"], ["Version", "Safari"]] as const)
    .flatMap(([token, name]) => { const hit = ua.match(new RegExp(token + "[/ ](\\d+)")); return hit ? [`${name} ${hit[1]}`] : []; })[0];
  return `${m ?? "Unknown Browser"} on ${os}`;
}

export type WatchReason = { code: "same" | "pair"; detail: string };
type Who = { id: string; email: string; signupMethod: string | null; createdAt: Date; riskStatus?: string };

/** The browser an account signed up from: its first session. */
async function signupBrowser(db: Db, customerId: string) {
  return (await db.siteSession.findFirst({ where: { customerId, userAgent: { not: null } }, orderBy: { createdAt: "asc" }, select: { userAgent: true } }))?.userAgent || null;
}

/** Which rules this account matches. */
export async function watchReasons(db: Db, c: Who, ua: string, rules: WatchRules): Promise<WatchReason[]> {
  const out: WatchReason[] = [];
  const method = (c.signupMethod ?? "").toLowerCase(), domain = c.email.slice(c.email.lastIndexOf("@") + 1).toLowerCase();
  if (rules.same?.methods.includes(method)) {
    const { count, minutes } = rules.same;
    // Accounts made in the minutes up to this one (itself included) whose first session has the very same browser string.
    const [row] = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM "SiteCustomer" c
      WHERE c."createdAt" > ${new Date(c.createdAt.getTime() - minutes * 60_000)} AND c."createdAt" <= ${c.createdAt} AND lower(c."signupMethod") = ${method}
        AND (SELECT s."userAgent" FROM "SiteSession" s WHERE s."customerId" = c.id AND s."userAgent" IS NOT NULL ORDER BY s."createdAt" LIMIT 1) = ${ua}`;
    const n = Number(row?.n ?? 0);
    if (n >= count) out.push({ code: "same", detail: `${n} new accounts with this same browser in ${minutes} minutes` });
  }
  if (rules.pairs.some((p) => p.method === method && ua.toLowerCase().includes(p.browser) && p.domains.includes(domain)))
    out.push({ code: "pair", detail: `Unusual mix: ${method} sign-up, ${browserLabel(ua)}, @${domain}` });
  return out;
}

/**
 * Run just before a free Welcome Pack is opened (outside that transaction, so the row survives the refusal).
 * Writes the hold when a rule matches. A failure here never stops a pack.
 */
export async function checkFreePack(db: PrismaClient, customer: Who, env: Env = process.env, mailer?: Mailer) {
  const mode = signupWatchMode(env);
  if (mode === "off" || customer.riskStatus === "trusted" || isTestEmail(customer.email, env as NodeJS.ProcessEnv)) return;
  try {
    const known = await db.siteFreePackHold.findUnique({ where: { customerId: customer.id } });
    if (known && !(known.status === "watch" && mode === "on")) return;
    const ua = await signupBrowser(db, customer.id);
    if (!ua) return;
    const reasons = await watchReasons(db, customer, ua, watchRules(env));
    if (!reasons.length || (await hasFirstPurchase(db, customer.id))) return;
    const status = mode === "on" ? "waiting" : "watch";
    const groupKey = createHash("sha256").update(`${customer.signupMethod}|${ua}`).digest("hex").slice(0, 16);
    const data = { status, groupKey, browser: browserLabel(ua), reasons: reasons as unknown as Prisma.InputJsonValue };
    if (known) await db.siteFreePackHold.updateMany({ where: { customerId: customer.id, status: "watch" }, data });
    else await db.siteFreePackHold.createMany({ data: [{ customerId: customer.id, ...data }], skipDuplicates: true });
    console.info(`[signup-watch] ${status} ${reasons.map((r) => r.code).join("+")}`);
    if (status === "waiting") void alertStaff(db, env, mailer).catch((e) => console.error("[signup-watch] staff alert", (e as Error).message));
  } catch (e) {
    console.error("[signup-watch] check failed; allowing", (e as Error).message);
  }
}

/** One email to staff per 3 hours at most while packs are waiting. */
async function alertStaff(db: Db, env: Env, mailer: Mailer = mailerFromEnv(env as NodeJS.ProcessEnv), now = new Date()) {
  const waiting = await db.siteFreePackHold.count({ where: { status: "waiting" } });
  const origin = (env.SITE_ORIGIN || env.CARDBIT_SITE_URL || "").replace(/\/$/, "");
  const text = `${waiting === 1 ? "1 free pack is" : `${waiting} free packs are`} waiting for a quick check.\n\nReview: ${origin}/staff/review#free-packs`;
  for (const to of (env.SITE_ALERT_EMAILS || env.SITE_STAFF_EMAILS || "").split(",").map((e) => e.trim()).filter(Boolean))
    await mailer.send({ to, subject: "Cardbit: free packs waiting for a check", text, html: `<p style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${text}</p>`, idempotencyKey: `free-pack-check:${Math.floor(now.getTime() / 10_800_000)}:${to}`, tags: { kind: "free_pack_check" } });
}

/** What a hold means for this account right now: its pack waits, was declined, or nothing (null). */
export async function freePackCheckState(db: Db, customerId: string, env: Env = process.env): Promise<"waiting" | "declined" | "preview" | null> {
  const mode = signupWatchMode(env);
  if (mode === "off") return null;
  const row = await db.siteFreePackHold.findUnique({ where: { customerId }, select: { status: true } });
  if (row?.status === "preview") return "preview";
  if (mode !== "on" || (row?.status !== "waiting" && row?.status !== "declined")) return null;
  if (row.status === "waiting" && (await hasFirstPurchase(db, customerId))) return null;
  return row.status;
}

/** Staff decision for one or more waiting packs. Only waiting rows change, so a second click does nothing. */
export async function decideFreePacks(db: PrismaClient, ids: string[], decision: "released" | "declined", by: string, now = new Date()) {
  let done = 0;
  for (const customerId of [...new Set(ids)].slice(0, 500)) {
    await db.$transaction(async (tx) => {
      const r = await tx.siteFreePackHold.updateMany({ where: { customerId, status: "waiting" }, data: { status: decision, decidedAt: now, decidedBy: by } });
      if (!r.count) return;
      done++;
      await addNoticeOnce(tx, customerId, decision);
    });
  }
  return done;
}
async function addNoticeOnce(tx: Prisma.TransactionClient, customerId: string, decision: "released" | "declined") {
  const dedupeKey = `free-pack-check:${decision}`;
  if (await tx.siteNotice.count({ where: { dedupeKey: `${customerId}:${dedupeKey}` } })) return; // a failed insert would end the transaction
  await addNotice(tx, customerId, decision === "released"
    ? { kind: "event", title: "Your Free Pack Is Ready", body: "Thanks for waiting. Your free pack passed its check. Tap to spin.", href: "/packs?free-pack=1", dedupeKey }
    : { kind: "event", title: "We Couldn’t Approve Your Free Pack", body: "It’s one free pack per person. If we got this wrong, email Support@cardbit.com.", href: "/policies#welcome-pack", dedupeKey });
}

/** Staff only: show or stop showing the waiting screen on their own account. */
export async function previewFreePackCheck(db: PrismaClient, staffId: string, on: boolean) {
  await db.siteFreePackHold.deleteMany({ where: { customerId: staffId, status: "preview" } });
  if (on) await db.siteFreePackHold.createMany({ data: [{ customerId: staffId, status: "preview", groupKey: "preview", browser: "Preview" }], skipDuplicates: true });
}

export type HoldRow = { id: string; email: string; joined: Date; at: Date; status: string; browser: string; reasons: string[]; decidedBy: string | null };
/** Everything the staff page shows: groups still open (waiting, or watched while staff-only) and the latest decisions. */
export async function freePackChecks(db: PrismaClient) {
  const [open, recent] = await Promise.all([
    db.siteFreePackHold.findMany({ where: { status: { in: ["waiting", "watch"] } }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.siteFreePackHold.findMany({ where: { status: { in: ["released", "declined"] } }, orderBy: { decidedAt: "desc" }, take: 20 }),
  ]);
  const people = new Map((await db.siteCustomer.findMany({ where: { id: { in: [...open, ...recent].map((h) => h.customerId) } }, select: { id: true, email: true, createdAt: true } })).map((c) => [c.id, c]));
  const view = (h: (typeof open)[number]): HoldRow[] => {
    const c = people.get(h.customerId);
    const reasons = Array.isArray(h.reasons) ? (h.reasons as { detail?: string }[]).map((r) => r.detail || "").filter(Boolean) : [];
    return c ? [{ id: c.id, email: c.email, joined: c.createdAt, at: h.createdAt, status: h.status, browser: h.browser, reasons, decidedBy: h.decidedBy }] : [];
  };
  const groups = new Map<string, HoldRow[]>();
  for (const h of open) groups.set(`${h.status}:${h.groupKey}`, [...(groups.get(`${h.status}:${h.groupKey}`) ?? []), ...view(h)]);
  return { groups: [...groups.values()].filter((g) => g.length).sort((a, b) => Number(b[0].status === "waiting") - Number(a[0].status === "waiting") || b.length - a.length), recent: recent.flatMap(view) };
}
