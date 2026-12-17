// Sealed inventory adjustment history (Trevor, Dec 17 2026: "We need to build an inventory adjustment history for the
// sealed products"). Shopify-style: every change to a sealed product's stock, newest first, with what happened, who did
// it, how many units and the Available / On Hand count right after it.
//
// Built from SiteCopyEvent (every copy status change is logged there with actor + reason), so it covers everything that
// already happened, not just changes from now on. Events of the same product with the same from/to, actor and reason in
// the same minute are one row ("Listed 100", "Into Booster Mystery Box 36"). Running counts are anchored on the live
// count now and walk back through the newer rows, so the top row always matches the Sealed Inventory table.
//
// Available = units we can still sell (Drafts, Card Shop, in a box pool). On Hand = units physically with us (everything
// except shipped and removed: a customer's unshipped sealed pack and a held giveaway prize still sit on our shelf).
import { Prisma, type PrismaClient } from "@prisma/client";
import { priceKey } from "./stock.server";

const AVAILABLE = ["DRAFT", "FOR_SALE", "POOLED"];
const GONE = ["SHIPPED", "REMOVED"];
const isAvailable = (s: string | null) => !!s && AVAILABLE.includes(s);
const isOnHand = (s: string | null) => !!s && !GONE.includes(s);
export const MAX_HISTORY_ROWS = 2000;

export type HistoryWho =
  | { kind: "staff"; email: string | null } // Card Broker (email when Card Broker sent who did it)
  | { kind: "customer"; id: string; name: string }
  | { kind: "system"; name: string };

export type HistoryRow = {
  at: string; // first event of the row
  key: string; // product key (printingKey|condition), same as Sealed Inventory rows
  title: string;
  language: string;
  image: string | null;
  activity: string; // "Listed", "Opened In A Box", "Sold Back", ...
  detail: string | null; // where it went or why ("Booster Mystery Box", staff reason)
  kind: "add" | "remove" | "move" | "ship" | "hold";
  who: HistoryWho;
  units: number; // copies in this row
  available: number; // change to Available (+ / - / 0)
  onHand: number; // change to On Hand
  availableAfter: number;
  onHandAfter: number;
  from: string | null;
  to: string;
  intake: string | null; // Card Broker receipt id for listings ("site:<id>" without the prefix), so Card Broker can name the lister
  note: string; // raw logged reason, for staff who want the exact record
};

type Group = {
  pk: string; cond: string; title: string; language: string; image: string | null;
  f: string | null; t: string; actor: string; reason: string; first: Date; n: number; newerA: number; newerH: number;
};

/**
 * Activity filter (Trevor, Dec 17 2026: "The adjustment history needs a filter for Listed and other statuses"). Same
 * order of checks as describeEvent, so a row's filter always matches its Activity name.
 */
export const ACTIVITY_TYPES = ["listed", "removed", "opened", "soldback", "shop", "shipping", "prizes", "returns", "pool", "other"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
const ACTIVITY_SQL = Prisma.sql`CASE
  WHEN reason LIKE 'intake %' THEN 'listed'
  WHEN t = 'REMOVED' THEN 'removed'
  WHEN reason LIKE 'pack opening %' THEN 'opened'
  WHEN reason ~ '^buyback [0-9]+ Cardbits' THEN 'soldback'
  WHEN reason LIKE 'bought for%' THEN 'shop'
  WHEN reason ~ '^(pack|single) [^ ]+ reversed' THEN 'returns'
  WHEN reason IN ('daily giveaway prize', 'removed from daily giveaway prizes') OR reason LIKE 'daily giveaway %'
    OR reason LIKE 'daily spin%' OR reason LIKE 'spark shop%' OR reason LIKE 'advent calendar%' THEN 'prizes'
  WHEN reason LIKE 'Account deleted%' THEN 'returns'
  WHEN reason ~ '^restock v[0-9]+: ' OR reason LIKE 'listed: sold back%' THEN 'pool'
  WHEN t IN ('SHIPPED', 'SHIP_LOCKED') OR (f = 'SHIP_LOCKED' AND t = 'VAULTED') THEN 'shipping'
  WHEN f = 'VAULTED' AND t = 'DRAFT' THEN 'returns'
  ELSE 'other' END`;

const STATUS_NAME: Record<string, string> = {
  DRAFT: "Drafts", FOR_SALE: "Card Shop", POOLED: "Box Pool", VAULTED: "Customer Vault", SHIP_LOCKED: "Packing To Ship",
  SHIPPED: "Shipped", REMOVED: "Removed", PRIZE: "Giveaway Prize",
};

/** What happened, in staff words. `pack` names a pack id; `opening` maps an opening id to its pack title. */
export function describeEvent(g: { f: string | null; t: string; reason: string }, pack: (id: string) => string, opening: (id: string) => string | null) {
  const r = g.reason || "";
  const m = (re: RegExp) => r.match(re);
  let x: RegExpMatchArray | null;
  const out = (activity: string, kind: HistoryRow["kind"], detail: string | null = null) => ({ activity, kind, detail });
  if (r.startsWith("intake ")) return out("Listed", "add", "Added to Drafts");
  if (g.t === "REMOVED") return out("Removed", "remove", r.replace(/^deleted:\s*/, "") || null);
  if ((x = m(/^pack opening (\S+)/))) return out("Opened In A Pack", "remove", opening(x[1]));
  if ((x = m(/^buyback (\d+) Cardbits/))) return out("Sold Back", "add", `For ${Number(x[1]).toLocaleString("en-US")} Cardbits`);
  if (r.startsWith("bought for")) return out("Bought In Card Shop", "remove", r.replace(/^bought for /, ""));
  if ((x = m(/^pack (\S+) reversed: ?(.*)$/))) return out("Pack Reversed", "add", x[2] || null);
  if ((x = m(/^single (\S+) reversed: ?(.*)$/))) return out("Purchase Reversed", "add", x[2] || null);
  if (r === "daily giveaway prize") return out("Held For Daily Giveaway", "hold");
  if (r === "removed from daily giveaway prizes") return out("Back From Daily Giveaway", "add");
  if (r.startsWith("daily giveaway ")) return out("Won In Daily Giveaway", "move", r.slice("daily giveaway ".length));
  if (r.startsWith("daily spin")) return out("Won In Daily Spin", "remove");
  if (r.startsWith("spark shop")) return out("Bought In Spark Shop", "remove", r.replace(/^spark shop /, ""));
  if (r.startsWith("advent calendar")) return out("Won In Advent Calendar", "remove");
  if (r.startsWith("Account deleted")) return out("Returned: Account Deleted", "add");
  if ((x = m(/^restock v\d+: (.*?) added to (\S+) pool/))) return out("Into Box Pool", "move", `${pack(x[2])} (${x[1]})`);
  if ((x = m(/^restock v\d+: added to (\S+) pool/))) return out("Into Box Pool", "move", pack(x[1]));
  if ((x = m(/^restock v\d+: (?:.*?)removed from (\S+) pool/))) return out("Out Of Box Pool", "move", pack(x[1]));
  if ((x = m(/^restock v\d+: held out of (\S+) for (.*?) \(/))) return out("Held Out Of Box Pool", "move", `${pack(x[1])} for ${x[2]}`);
  if ((x = m(/^restock v\d+: back in (\S+) after/))) return out("Into Box Pool", "move", pack(x[1]));
  if (r.startsWith("listed: sold back")) return out("Listed In Card Shop", "move");
  if (g.t === "SHIPPED") return out("Shipped To Customer", "ship");
  if (g.t === "SHIP_LOCKED") return out("Shipment Requested", "move");
  if (g.f === "SHIP_LOCKED" && g.t === "VAULTED") return out("Shipment Cancelled", "move");
  if (g.f === "VAULTED" && g.t === "DRAFT") return out("Returned To Stock", "add", r || null);
  // Anything else: say the move plainly and keep the logged reason.
  const a = isAvailable(g.t) ? 1 : 0, b = isAvailable(g.f) ? 1 : 0;
  return out(`${STATUS_NAME[g.f ?? ""] ?? "New"} → ${STATUS_NAME[g.t] ?? g.t}`, a > b ? "add" : a < b ? "remove" : "move", r || null);
}

function who(actor: string, names: Map<string, string>): HistoryWho {
  const a = actor || "";
  if (a.startsWith("customer:")) {
    const id = a.slice("customer:".length);
    return { kind: "customer", id, name: names.get(id) ?? "Customer" };
  }
  if (a === "card-broker" || a === "cardbroker") return { kind: "staff", email: null };
  if (a.startsWith("cardbroker:")) return { kind: "staff", email: a.slice("cardbroker:".length) };
  if (a.startsWith("staff:")) return { kind: "staff", email: a.slice("staff:".length) };
  const friendly: Record<string, string> = { "auto-restock": "Auto Restock", auto: "Auto Restock" };
  return { kind: "system", name: friendly[a] ?? (a ? a.replace(/[-_:]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "System") };
}

/**
 * Adjustment history for one sealed product (key = "printingKey|condition" from Sealed Inventory) or every sealed product
 * (no key), newest first. `changes` (default true) keeps only rows that change Available or On Hand; false also shows box
 * pool moves and other status moves. `activity` (one of ACTIVITY_TYPES) keeps only that kind of row. `offset`/`limit`
 * page through at most MAX_HISTORY_ROWS rows.
 */
export async function sealedHistory(
  db: PrismaClient,
  query: { key?: unknown; changes?: unknown; offset?: unknown; limit?: unknown; q?: unknown; activity?: unknown } = {},
) {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(query.limit) || 50)));
  const offset = Math.min(MAX_HISTORY_ROWS - limit, Math.max(0, Math.floor(Number(query.offset) || 0)));
  const changes = query.changes !== false && query.changes !== "false";
  const key = typeof query.key === "string" ? query.key.slice(0, 400) : "";
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const cut = key.lastIndexOf("|");
  if (key && cut < 1) throw Error("Unknown product.");
  const pk = key ? key.slice(0, cut) : null;
  const condFold = key ? key.slice(cut + 1) : null;

  const product = pk
    ? Prisma.sql`AND c."printingKey" = ${pk} AND lower(c.condition) = ${condFold}`
    : q
      ? Prisma.sql`AND (c.title ILIKE ${"%" + q + "%"} OR c."setName" ILIKE ${"%" + q + "%"})`
      : Prisma.empty;
  const avail = (col: Prisma.Sql) => Prisma.sql`COALESCE(${col} IN ('DRAFT','FOR_SALE','POOLED'), false)`;
  const hand = (col: Prisma.Sql) => Prisma.sql`COALESCE(${col} NOT IN ('SHIPPED','REMOVED'), false)`;
  const f = Prisma.sql`f`, t = Prisma.sql`t`;
  const activity = typeof query.activity === "string" && (ACTIVITY_TYPES as readonly string[]).includes(query.activity) ? (query.activity as ActivityType) : null;
  // An activity filter shows every row of that type (Box Pool moves change no counts, so Stock Changes would hide them all).
  const onlyChanges = changes && !activity ? Prisma.sql`AND (da <> 0 OR dh <> 0)` : Prisma.empty;
  const onlyActivity = activity ? Prisma.sql`AND cat = ${activity}` : Prisma.empty;
  const take = offset + limit + 1;
  // Running counts come from a window over EVERY row of the product (newer_a / newer_h = change made by all newer rows),
  // so a filtered list still shows the true Available / On Hand right after each change.
  const groups = await db.$queryRaw<Group[]>`
    WITH ev AS (
      SELECT c."printingKey" pk, lower(c.condition) cond, max(c.title) title, max(c.language) language, max(c.image) image,
             e."fromStatus" f, e."toStatus" t, e.actor, e.reason, date_trunc('minute', e."createdAt") mn, min(e."createdAt") fst, count(*)::int n
      FROM "SiteCopyEvent" e JOIN "SiteCopy" c ON c.id = e."copyId"
      WHERE c.kind = 'sealed' AND c.demo = false AND e."fromStatus" IS DISTINCT FROM e."toStatus" ${product}
      GROUP BY c."printingKey", lower(c.condition), e."fromStatus", e."toStatus", e.actor, e.reason, date_trunc('minute', e."createdAt")
    ), w AS (
      SELECT ev.*,
             n * (${avail(t)}::int - ${avail(f)}::int) da,
             n * (${hand(t)}::int - ${hand(f)}::int) dh,
             ${ACTIVITY_SQL} cat
      FROM ev
    ), r AS (
      SELECT w.*,
             COALESCE(SUM(da) OVER (PARTITION BY pk, cond ORDER BY mn DESC, fst DESC, reason, t, f, actor ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)::int newer_a,
             COALESCE(SUM(dh) OVER (PARTITION BY pk, cond ORDER BY mn DESC, fst DESC, reason, t, f, actor ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)::int newer_h
      FROM w
    )
    SELECT pk, cond, title, language, image, f, t, actor, reason, fst AS "first", n, newer_a "newerA", newer_h "newerH"
    FROM r WHERE true ${onlyChanges} ${onlyActivity}
    ORDER BY mn DESC, fst DESC, reason, t, f, actor
    LIMIT ${take}`;
  const more = groups.length > offset + limit;

  // Live counts per product now; each row's count = now minus what every newer row changed.
  const keys = [...new Set(groups.map((g) => priceKey(g.pk, g.cond)))];
  const now = new Map<string, { available: number; onHand: number }>();
  if (keys.length) {
    const pks = [...new Set(groups.map((g) => g.pk))];
    const counts = await db.siteCopy.groupBy({
      by: ["printingKey", "condition", "status"],
      where: { kind: "sealed", demo: false, printingKey: { in: pks } },
      _count: { _all: true },
    });
    for (const c of counts) {
      const k = priceKey(c.printingKey, c.condition);
      const cur = now.get(k) ?? { available: 0, onHand: 0 };
      if (isAvailable(c.status)) cur.available += c._count._all;
      if (isOnHand(c.status)) cur.onHand += c._count._all;
      now.set(k, cur);
    }
  }

  const packTitles = new Map((await db.sitePack.findMany({ select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  const openingIds = [...new Set(groups.map((g) => g.reason.match(/^pack opening (\S+)/)?.[1]).filter((x): x is string => !!x))];
  const openings = new Map(
    (openingIds.length ? await db.siteOpening.findMany({ where: { id: { in: openingIds } }, select: { id: true, packId: true } }) : []).map((o) => [o.id, o.packId]),
  );
  const customerIds = [...new Set(groups.map((g) => (g.actor.startsWith("customer:") ? g.actor.slice(9) : "")).filter(Boolean))];
  const names = new Map(
    (customerIds.length ? await db.siteCustomer.findMany({ where: { id: { in: customerIds } }, select: { id: true, username: true, email: true } }) : []).map((c) => [
      c.id,
      c.username || c.email,
    ]),
  );
  const pack = (id: string) => packTitles.get(id) ?? id;
  const opening = (id: string) => {
    const p = openings.get(id);
    return p ? pack(p) : null;
  };

  const rows: HistoryRow[] = [];
  for (const g of groups.slice(0, offset + limit)) {
    const k = priceKey(g.pk, g.cond);
    const live = now.get(k) ?? { available: 0, onHand: 0 };
    const cur = { available: live.available - g.newerA, onHand: live.onHand - g.newerH };
    const dA = g.n * ((isAvailable(g.t) ? 1 : 0) - (isAvailable(g.f) ? 1 : 0));
    const dH = g.n * ((isOnHand(g.t) ? 1 : 0) - (isOnHand(g.f) ? 1 : 0));
    const d = describeEvent(g, pack, opening);
    rows.push({
      at: g.first.toISOString(),
      key: k,
      title: g.title,
      language: g.language,
      image: g.image,
      activity: d.activity,
      detail: d.detail,
      kind: d.kind,
      who: who(g.actor, names),
      units: g.n,
      available: dA,
      onHand: dH,
      availableAfter: cur.available,
      onHandAfter: cur.onHand,
      from: g.f,
      to: g.t,
      intake: g.reason.match(/^intake site:(\S+)/)?.[1] ?? null,
      note: g.reason,
    });
  }
  return { rows: rows.slice(offset), offset, limit, more: more && offset + limit < MAX_HISTORY_ROWS, changes, activity };
}
