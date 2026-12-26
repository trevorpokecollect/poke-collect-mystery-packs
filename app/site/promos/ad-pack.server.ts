// The free pack page for ad clicks (ad-pack.ts): which packs its reel shows, when Home draws it, and how the half test is going.
import type { PrismaClient } from "@prisma/client";
import { siteOrigin } from "../core/auth.server";
import { packEnded } from "../core/restock.server";
import { testCustomerIds } from "../core/test-accounts.server";
import { packSlug } from "../seo-content.server";
import { AD_COOKIE, adPackArm, adPackBlock, adPackLanding, adPackPreview, adPackTrying, reelOrder, type AdPackArm } from "./ad-pack";
import { awayFor } from "./app-chrome";
import { smsJoined } from "./sms-consent";
import { freeSpinKind, slabInvasionKinds, welcomePackOn } from "./welcome-pack.server";

const PACKS_MS = 5 * 60_000;
let packs: { at: number; slugs: string[] } | null = null;

/** The packs the free spin can land on, as the spin window shows them. Read at most every five minutes. */
async function reelPacks(db: PrismaClient) {
  if (packs && Date.now() - packs.at < PACKS_MS) return packs.slugs;
  const [rows, invasion] = await Promise.all([db.sitePack.findMany({ where: { active: true, priceBits: { gt: 0 } } }), slabInvasionKinds(db)]);
  const slugs = reelOrder(rows.filter((p) => !packEnded(p) && freeSpinKind(p, invasion)).map((p) => packSlug(p.id)));
  packs = { at: Date.now(), slugs };
  return slugs;
}

/** What goes ahead of Home for this request, or null for the normal Home. */
export async function adPackFor(db: PrismaClient, request: Request) {
  if (!welcomePackOn()) return null;
  const { search } = new URL(request.url), cookie = request.headers.get("cookie"), trying = adPackTrying(search), preview = !trying && adPackPreview(cookie);
  if (!trying && !preview && adPackArm(search, cookie) !== "page") return null;
  const to = awayFor(request, trying);
  return adPackBlock(await reelPacks(db).catch(() => packs?.slugs ?? []), search, preview, to && { to, origin: siteOrigin() });
}

export const adPackCookie = (on: boolean, seconds: number) => `${AD_COOKIE}=${on ? 1 : ""}; Path=/; Max-Age=${on ? seconds : 0}; SameSite=Lax; Secure`;

export type AdPackStats = Record<AdPackArm, { clicks: number; signedIn: number; texts: number; opened: number; bought: number; cents: number }>;
const DAYS = 14;

/** Ad clicks in the last 14 days by first screen, and how many people went on to sign in, join texts, open the free pack and pay for the
 *  first time (Cardbits, a gift card or Pack Pass, on any later visit too), with everything those first-time buyers have paid. Someone who finished in Chrome or Safari counts for the screen the ad opened on. Staff and test accounts are left out. */
export async function adPackStats(db: PrismaClient, now = new Date()): Promise<AdPackStats> {
  const since = new Date(now.getTime() - DAYS * 86_400_000), testers = new Set(await testCustomerIds(db));
  const one = async (arm: AdPackArm) => {
    const land = adPackLanding(arm), visit = { staff: false, startedAt: { gte: since } };
    const [clicks, known] = await Promise.all([
      db.siteVisit.count({ where: { ...visit, landingPath: land.click } }),
      db.siteVisit.findMany({ where: { ...visit, landingPath: { in: [land.click, ...land.again] }, customerId: { not: null } }, orderBy: { startedAt: "asc" }, select: { customerId: true, startedAt: true } }),
    ]);
    const first = new Map<string, Date>();
    for (const v of known) if (!testers.has(v.customerId!) && !first.has(v.customerId!)) first.set(v.customerId!, v.startedAt);
    const ids = [...first.keys()];
    const paid = { customerId: { in: ids }, cents: { gt: 0 } }, fields = { customerId: true, createdAt: true, cents: true };
    const [marketing, openings, topups, passes] = await Promise.all([
      db.siteMarketing.findMany({ where: { customerId: { in: ids } } }),
      db.siteOpening.findMany({ where: { customerId: { in: ids }, priceBits: 0, demo: false, promo: null }, select: { customerId: true, createdAt: true } }),
      db.siteTopup.findMany({ where: { ...paid, status: { not: "PENDING" } }, select: fields }),
      db.siteSubscriptionPayment.findMany({ where: paid, select: fields }),
    ]);
    const after = (id: string, at: Date | null) => !!at && at >= first.get(id)!;
    const payments = [...topups, ...passes], past = new Set(payments.filter((p) => !after(p.customerId, p.createdAt)).map((p) => p.customerId));
    const fresh = payments.filter((p) => !past.has(p.customerId));
    return {
      clicks,
      signedIn: ids.length,
      texts: marketing.filter((m) => smsJoined(m) && after(m.customerId, m.smsRequestedAt)).length,
      opened: new Set(openings.filter((o) => after(o.customerId, o.createdAt)).map((o) => o.customerId)).size,
      bought: new Set(fresh.map((p) => p.customerId)).size,
      cents: fresh.reduce((n, p) => n + p.cents, 0),
    };
  };
  const [page, home] = await Promise.all([one("page"), one("home")]);
  return { page, home };
}

export function adPackStatsHtml(s: AdPackStats) {
  if (!s.page.clicks && !s.home.clicks) return "";
  const line = (name: string, a: AdPackStats["page"]) => {
    const of = (v: number) => `${v.toLocaleString("en-US")}${a.clicks ? ` (${Math.round((v / a.clicks) * 100)}%)` : ""}`;
    return a.clicks ? `<b>${name}:</b> ${a.clicks.toLocaleString("en-US")} ad clicks, ${of(a.signedIn)} signed in, ${of(a.texts)} joined texts, ${of(a.opened)} opened the free pack, ${of(a.bought)} bought for the first time${a.bought ? ` ($${Math.round(a.cents / 100).toLocaleString("en-US")} so far)` : ""}.` : "";
  };
  return `<p><b class="on">Last ${DAYS} Days.</b> ${[line("Free Pack Page", s.page), line("Normal Home", s.home)].filter(Boolean).join("<br>")}</p>`;
}
