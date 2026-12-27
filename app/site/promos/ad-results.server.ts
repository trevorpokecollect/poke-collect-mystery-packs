// What each ad brought in, for staff (/new-buyer-offers): new accounts, buyers and the people who went on to tap the Whatnot invite.
// Card Broker's Marketing tab has accounts and sales by ad, and its Poke-Collect tab has Whatnot taps by the place they happened;
// nothing joined the two (Trevor, Dec 27 2026, on the Whatnot jump: "the other component is the mew ad and adding the whatnot
// entries to that giveaway"). A tap opens the invite. Whatnot never tells us who joined, so a tap is not a sign-up.
import { Prisma, type PrismaClient } from "@prisma/client";
import { TZ, localDay, notStaff, paymentsSql, zonedMidnight } from "../analytics/report.server";
import { esc } from "../core/simple-page";
import { testCustomerIds } from "../core/test-accounts.server";

/** ad: the campaign on the ad's link; "" = arrived on the Mew page without one. people: browsers. taps: people, not taps. */
export type AdResult = { ad: string; people: number; joined: number; bought: number; cents: number; taps: number };

const DAY = 86_400_000, MAX_DAYS = 30, SHOWN = 10;
export const AD_DAYS = [1, 3, 7, 14];
/** ?days= on the staff page: today and the days before it. */
export const adDays = (raw: string | null) => Math.min(MAX_DAYS, Math.max(1, Math.floor(Number(raw)) || 7));
/** Midnight in Chicago at the start of the first of those days. */
export const adSince = (days: number, now = new Date()) => zonedMidnight(localDay(new Date(now.getTime() - (days - 1) * DAY), TZ), TZ);

/**
 * An ad brought in the browsers whose first visit ever came from it, and the accounts made there. Facebook and Instagram on Android
 * finish a Google sign-in in Chrome, and the Mew page's ad tag doesn't go along, so those show up without an ad. Members from
 * before the ad, staff and test accounts are left out.
 */
export async function adResults(db: PrismaClient, days: number, now = new Date()): Promise<AdResult[]> {
  const since = adSince(days, now), ids = await testCustomerIds(db);
  const rows = await db.$queryRaw<{ ad: string; people: bigint; joined: bigint; bought: bigint; cents: bigint; taps: bigint }[]>`
    WITH b AS (
      SELECT DISTINCT ON (v."visitorId") v."visitorId" browser, v."startedAt" at,
             CASE WHEN v.source = 'paid' THEN coalesce(v."utmCampaign", v."sourceName", 'Other') ELSE '' END ad
      FROM "SiteVisit" v
      WHERE v."startedAt" >= ${since} AND v."startedAt" <= ${now}
        AND (v.source = 'paid' OR (v."landingPath" = '/mew' AND v."utmCampaign" IS NULL))
        AND NOT EXISTS (SELECT 1 FROM "SiteVisit" o WHERE o."visitorId" = v."visitorId" AND (o.staff OR o."startedAt" < v."startedAt"))
      ORDER BY v."visitorId", v."startedAt"
    ),
    -- Which accounts signed in on those browsers.
    l AS (SELECT DISTINCT b.browser, b.ad, b.at, v."customerId" id FROM b JOIN "SiteVisit" v ON v."visitorId" = b.browser WHERE v."customerId" IS NOT NULL),
    -- The new ones. Back from a sign-in in Chrome, the account is a moment older than the visit. A browser with an ad's tag goes first.
    a AS (
      SELECT DISTINCT ON (l.id) l.id, l.ad FROM l JOIN "SiteCustomer" c ON c.id = l.id
      WHERE c."createdAt" >= l.at - interval '10 minutes' AND ${notStaff(Prisma.sql`l.id`, ids)}
      ORDER BY l.id, l.ad = '', l.at
    ),
    -- Browsers of people who weren't members before.
    n AS (SELECT browser, ad FROM b WHERE NOT EXISTS (SELECT 1 FROM l WHERE l.browser = b.browser AND l.id NOT IN (SELECT id FROM a))),
    t AS (
      SELECT DISTINCT coalesce(a.ad, n.ad) ad, coalesce(a.id, o."visitorId") who
      FROM "SiteOutboundClick" o
      LEFT JOIN l ON o."customerId" IS NULL AND l.browser = o."visitorId"
      LEFT JOIN a ON a.id = coalesce(o."customerId", l.id)
      LEFT JOIN n ON o."customerId" IS NULL AND n.browser = o."visitorId"
      WHERE o.dest = 'whatnot-invite' AND NOT o.staff AND o."createdAt" >= ${since} AND o."createdAt" <= ${now}
        AND (a.id IS NOT NULL OR n.browser IS NOT NULL)
    ),
    p AS (SELECT a.ad, count(DISTINCT a.id) bought, sum(pay.cents) cents FROM a JOIN (${paymentsSql()}) pay ON pay."customerId" = a.id GROUP BY 1)
    SELECT x.ad, x.people, (SELECT count(*) FROM a WHERE a.ad = x.ad) joined, coalesce(p.bought, 0) bought, coalesce(p.cents, 0)::bigint cents,
           (SELECT count(*) FROM t WHERE t.ad = x.ad) taps
    FROM (SELECT ad, count(*) people FROM n GROUP BY 1) x LEFT JOIN p ON p.ad = x.ad
    ORDER BY x.ad = '', x.people DESC, x.ad`;
  return rows.map((r) => ({ ad: r.ad, people: Number(r.people), joined: Number(r.joined), bought: Number(r.bought), cents: Number(r.cents), taps: Number(r.taps) }));
}

export function adResultsHtml(rows: AdResult[], days: number, path: string, now = new Date()) {
  const n = (v: number) => v.toLocaleString("en-US");
  const line = (r: AdResult) =>
    `<b>${r.ad ? esc(r.ad) : "Mew Page, No Ad Tag"}:</b> ${n(r.people)} ${r.people === 1 ? "person" : "people"}, ${n(r.joined)} new ${r.joined === 1 ? "account" : "accounts"}, ${n(r.bought)} bought${r.bought ? ` ($${n(Math.round(r.cents / 100))})` : ""}, ${n(r.taps)} tapped the Whatnot invite.`;
  const ads = rows.filter((r) => r.ad), rest = ads.length - SHOWN;
  const shown = [...ads.slice(0, SHOWN).map(line), ...(rest > 0 ? [`${n(rest)} smaller ones aren’t listed.`] : []), ...rows.filter((r) => !r.ad).map(line)];
  const from = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(adSince(days, now));
  return (
    `<p><b class="on">${days === 1 ? "Today" : `Since ${from}`}.</b> ${shown.join("<br>") || "Nobody new came from an ad yet."}</p>` +
    `<div class="row">${AD_DAYS.map((d) => `<a${d === days ? ` class="main" aria-current="true"` : ""} style="flex-basis:calc(50% - 8px)" href="${path}?days=${d}#ads">${d === 1 ? "Today" : `${d} Days`}</a>`).join("")}</div>`
  );
}
