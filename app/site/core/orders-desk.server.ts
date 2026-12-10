// Read-only orders and customers feed for Card Broker's Cardbit workspace (/internal/site-orders).
// Customer data stays minimal: id, email and name; shipments show city/state only.
import type { PrismaClient } from "@prisma/client";

export const ORDER_TYPES = ["PACK", "SINGLE", "BUYBACK", "SHIPPING", "TOPUP", "PASS"] as const; // PASS = Pack Pass monthly payment
export type OrderType = (typeof ORDER_TYPES)[number];

export type OrderRow = {
  id: string;
  type: OrderType;
  createdAt: string;
  customerId: string;
  email: string | null;
  title: string;
  bits: number | null; // Cardbits moved (spent negative, received positive)
  cents: number | null; // dollars charged, in cents
  status: string;
  demo: boolean;
  detail: string | null;
  image: string | null;
  name?: string | null; // customer name, or the ship-to name on ship requests (Card Broker order cards, Dec 8 2026)
  images?: string[]; // up to 4 card pictures (ship requests)
};

export type OrdersQuery = { type?: string; q?: string; before?: string; limit?: number; demo?: "only" | "hide"; status?: string };

// Status buttons on Card Broker Orders (Trevor 2026-12-05 top-ups; 2026-12-07 every type with states).
// Each filter is a Prisma where for that type's table; counts use the same customer search across every date.
// PENDING top-up = checkout started, never paid. Ship "To Ship" excludes held shipments (shipping/hold.server.ts).
export const TOPUP_STATUS_FILTERS = ["PENDING", "CREDITED", "REFUNDED", "CHARGEBACK"] as const;
const chargeback = { status: { startsWith: "CHARGEBACK" } };
const unheld = (now: Date) => ({ OR: [{ approvedAt: { not: null } }, { approvalNeeded: false, OR: [{ holdUntil: null }, { holdUntil: { lte: now } }] }] });
const held = (now: Date) => ({ status: "PAID", approvedAt: null, OR: [{ approvalNeeded: true }, { holdUntil: { gt: now } }] });
type Where = Record<string, unknown>;
export const STATUS_FILTERS: Partial<Record<OrderType, Record<string, (now: Date) => Where>>> = {
  SHIPPING: {
    TO_SHIP: (now) => ({ status: { in: ["PAID", "LABEL_PENDING"] }, ...unheld(now) }),
    OVERDUE: (now) => ({ status: { in: ["PAID", "LABEL_PENDING"] }, processBy: { lt: now }, ...unheld(now) }),
    ON_HOLD: held,
    LABEL_PURCHASED: () => ({ status: "LABEL_PURCHASED" }),
    IN_TRANSIT: () => ({ status: "IN_TRANSIT" }),
    DELIVERED: () => ({ status: "DELIVERED" }),
    PROBLEM: () => ({ status: { in: ["EXCEPTION", "RETURNED"] } }),
    CANCELED: () => ({ status: "CANCELED" }),
    DRAFT: () => ({ status: "DRAFT" }),
  },
  PACK: {
    OPENED: () => ({ revealedAt: { not: null }, reversedAt: null }),
    SEALED: () => ({ sealed: true, revealedAt: null, reversedAt: null }),
    REVERSED: () => ({ reversedAt: { not: null } }),
  },
  TOPUP: {
    PENDING: () => ({ status: "PENDING" }),
    CREDITED: () => ({ status: "CREDITED" }),
    REFUNDED: () => ({ status: "REFUNDED" }),
    CHARGEBACK: () => chargeback,
  },
  PASS: {
    CREDITED: () => ({ status: "CREDITED" }),
    REFUNDED: () => ({ status: "REFUNDED" }),
    CHARGEBACK: () => chargeback,
  },
};
const statusWhere = (type: OrderType, status: string | undefined, types: OrderType[], now: Date): Where => {
  if (types.length !== 1 || types[0] !== type || !status) return {};
  const f = STATUS_FILTERS[type]?.[status];
  return f ? f(now) : {};
};

const city = (a: unknown) => {
  const v = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
  return [v.city, v.state].filter((x) => typeof x === "string" && x).join(", ") || null;
};

/**
 * Order search (Trevor 2026-12-10: staff couldn't find a ship request after printing the wrong label).
 * Matches the customer's email, account name or id on every order type, and on ship requests also the
 * ship-to name and email, the tracking number, the packing-slip order number (CB-XXXXXXXX) and the shipment id.
 * Any other order matches its own id. Case never matters. Returns Prisma wheres combined with AND by the caller.
 */
export async function searchWhere(db: PrismaClient, q: string): Promise<{ who: Where; shipWho: Where }> {
  if (!q) return { who: {}, shipWho: {} };
  const ci = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const customers = await db.siteCustomer.findMany({
    where: { OR: [{ email: ci(q) }, { name: ci(q) }, { id: q }] },
    select: { id: true },
    take: 500,
  });
  const ids = customers.map((c) => c.id);
  const orderNo = q.replace(/^#/, "").replace(/^cb-?/, "");
  const compact = q.replace(/\s+/g, "");
  const who: Where = { OR: [{ customerId: { in: ids } }, { id: q }] };
  const shipWho: Where = {
    OR: [
      { customerId: { in: ids } },
      { id: q },
      { toName: ci(q) },
      { toEmail: ci(q) },
      ...(compact.length >= 6 ? [{ trackingNumber: ci(compact) }] : []),
      ...(/^[a-z0-9]{6,}$/.test(orderNo) ? [{ id: { endsWith: orderNo } }] : []),
    ],
  };
  return { who, shipWho };
}

/** Newest first across every order type. `before` is the createdAt of the last row of the previous page. */
export async function listOrders(db: PrismaClient, query: OrdersQuery) {
  const types = (ORDER_TYPES as readonly string[]).includes(query.type || "") ? [query.type as OrderType] : [...ORDER_TYPES];
  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
  const before = query.before && !Number.isNaN(Date.parse(query.before)) ? new Date(query.before) : undefined;
  const q = (query.q || "").trim().toLowerCase().slice(0, 120);
  const { who, shipWho } = await searchWhere(db, q);
  const at = before ? { createdAt: { lt: before } } : {};
  const take = limit + 1;
  const rows: OrderRow[] = [];
  const want = (t: OrderType) => types.includes(t);
  const now = new Date();
  const demoWhere = query.demo === "only" ? { demo: true } : query.demo === "hide" ? { demo: false } : {};

  const [openings, ledger, shipments, topups, passes] = await Promise.all([
    want("PACK") ? db.siteOpening.findMany({ where: { AND: [who, { ...at, ...demoWhere }, statusWhere("PACK", query.status, types, now)] }, orderBy: { createdAt: "desc" }, take }) : [],
    want("SINGLE") || want("BUYBACK")
      ? db.siteLedger.findMany({ where: { AND: [who], ...at, kind: { in: types.filter((t) => t === "SINGLE" || t === "BUYBACK") } }, orderBy: { createdAt: "desc" }, take })
      : [],
    want("SHIPPING") ? db.siteShipment.findMany({ where: { AND: [shipWho, at, statusWhere("SHIPPING", query.status, types, now)] }, orderBy: { createdAt: "desc" }, take, include: { items: { select: { image: true }, take: 4 } } }) : [],
    want("TOPUP") ? db.siteTopup.findMany({ where: { AND: [who, at, statusWhere("TOPUP", query.status, types, now)] }, orderBy: { createdAt: "desc" }, take }) : [],
    want("PASS")
      ? db.siteSubscriptionPayment.findMany({ where: { AND: [who, at, statusWhere("PASS", query.status, types, now)] }, orderBy: { createdAt: "desc" }, take, include: { subscription: { select: { tier: true, provider: true } } } })
      : [],
  ]);
  const packs = new Map((await db.sitePack.findMany({ select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  for (const o of openings)
    rows.push({
      id: o.id,
      type: "PACK",
      createdAt: o.createdAt.toISOString(),
      customerId: o.customerId,
      email: null,
      title: packs.get(o.packId) ?? o.packId,
      bits: -o.priceBits,
      cents: null,
      status: o.reversedAt ? "Reversed" : o.sealed && !o.revealedAt ? "Sealed" : o.revealedAt ? "Opened" : "Opening",
      demo: o.demo,
      detail: null,
      image: null,
    });
  const copyIds = ledger.filter((l) => l.ref).map((l) => l.ref!);
  const copies = new Map((copyIds.length ? await db.siteCopy.findMany({ where: { id: { in: copyIds } }, select: { id: true, image: true, demo: true, title: true } }) : []).map((c) => [c.id, c]));
  for (const l of ledger) {
    const c = l.ref ? copies.get(l.ref) : undefined;
    if (query.demo === "only" && !c?.demo) continue;
    if (query.demo === "hide" && c?.demo) continue;
    rows.push({
      id: l.id,
      type: l.kind as OrderType,
      createdAt: l.createdAt.toISOString(),
      customerId: l.customerId,
      email: null,
      title: c?.title ?? l.note ?? l.kind,
      bits: l.delta,
      cents: null,
      status: "Done",
      demo: Boolean(c?.demo),
      detail: l.note,
      image: c?.image ?? null,
    });
  }
  if (query.demo !== "only")
    for (const s of shipments)
      rows.push({
        id: s.id,
        type: "SHIPPING",
        createdAt: s.createdAt.toISOString(),
        customerId: s.customerId,
        email: null,
        title: `Ship ${s.cardCount} card${s.cardCount === 1 ? "" : "s"}`,
        bits: s.feeBits ? -s.feeBits : null,
        cents: s.feeCents || null,
        status: s.status,
        demo: false,
        name: s.toName,
        images: s.items.map((i) => i.image).filter((x): x is string => !!x),
        detail: [city(s.toAddress), s.carrier && s.trackingNumber ? `${s.carrier} ${s.trackingNumber}` : null].filter(Boolean).join(" · ") || null,
        image: null,
      });
  if (query.demo !== "only")
    for (const t of topups)
      rows.push({
        id: t.id,
        type: "TOPUP",
        createdAt: t.createdAt.toISOString(),
        customerId: t.customerId,
        email: null,
        title: t.kind === "GIFT" ? `Gift Card · ${(t.baseBits + t.bonusBits).toLocaleString("en-US")} Cardbits` : `${(t.baseBits + t.bonusBits).toLocaleString("en-US")} Cardbits`,
        bits: t.baseBits + t.bonusBits,
        cents: t.cents,
        status: t.status,
        demo: false,
        detail: `${t.provider}${t.kind === "GIFT" ? " · gift card (no Cardbits to the buyer)" : ""}${t.bonusBits ? ` · ${t.bonusBits.toLocaleString("en-US")} bonus` : ""}`,
        image: null,
      });
  if (query.demo !== "only")
    for (const p of passes)
      rows.push({
        id: p.id,
        type: "PASS",
        createdAt: p.createdAt.toISOString(),
        customerId: p.customerId,
        email: null,
        title: `Pack Pass ${p.subscription.tier.charAt(0).toUpperCase()}${p.subscription.tier.slice(1)}`,
        bits: p.paidBits + p.bonusBits,
        cents: p.cents,
        status: p.status,
        demo: false,
        detail: p.subscription.provider,
        image: null,
      });
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
  const page = rows.slice(0, limit);
  const people = new Map((await db.siteCustomer.findMany({ where: { id: { in: [...new Set(page.map((r) => r.customerId))] } }, select: { id: true, email: true, name: true } })).map((c) => [c.id, c]));
  for (const r of page) {
    r.email = people.get(r.customerId)?.email ?? null;
    if (r.name == null) r.name = people.get(r.customerId)?.name ?? null;
  }
  const next = rows.length > limit ? page[page.length - 1].createdAt : null;
  const only = types.length === 1 ? types[0] : null;
  const filters = only ? STATUS_FILTERS[only] : undefined;
  if (!only || !filters || (query.demo === "only" && only !== "PACK")) return { orders: page, next };
  // Counts for the status buttons (same customer search and demo filter, every date).
  const count = (where: Where): Promise<number> => {
    if (only === "PACK") return db.siteOpening.count({ where: { AND: [who, demoWhere, where] } });
    if (only === "SHIPPING") return db.siteShipment.count({ where: { AND: [shipWho, where] } });
    if (only === "TOPUP") return db.siteTopup.count({ where: { AND: [who, where] } });
    return db.siteSubscriptionPayment.count({ where: { AND: [who, where] } });
  };
  const keys = Object.keys(filters);
  const totals = await Promise.all([count({}), ...keys.map((k) => count(filters[k](now)))]);
  const statusCounts: Record<string, number> = { ALL: totals[0] };
  keys.forEach((k, i) => (statusCounts[k] = totals[i + 1]));
  if (only !== "TOPUP") return { orders: page, next, statusCounts };
  const topupCounts = statusCounts; // older Card Broker builds read topupCounts
  return { orders: page, next, statusCounts, topupCounts };
}

/** Customers newest first with balance and lifetime totals. */
export async function listCustomers(db: PrismaClient, query: { q?: string; before?: string; limit?: number }) {
  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
  const q = (query.q || "").trim().toLowerCase().slice(0, 120);
  const before = query.before && !Number.isNaN(Date.parse(query.before)) ? new Date(query.before) : undefined;
  const rows = await db.siteCustomer.findMany({
    where: { ...(q ? { OR: [{ email: { contains: q } }, { name: { contains: q, mode: "insensitive" } }] } : {}), ...(before ? { createdAt: { lt: before } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    select: { id: true, email: true, name: true, frozenAt: true, closedAt: true, createdAt: true },
  });
  const page = rows.slice(0, limit);
  const ids = page.map((c) => c.id);
  const [wallets, opens, vault, topups] = await Promise.all([
    db.siteWallet.findMany({ where: { customerId: { in: ids } } }),
    db.siteOpening.groupBy({ by: ["customerId"], where: { customerId: { in: ids } }, _count: { _all: true }, _sum: { priceBits: true } }),
    db.siteCopy.groupBy({ by: ["ownerId"], where: { ownerId: { in: ids }, status: "VAULTED" }, _count: { _all: true } }),
    db.siteTopup.groupBy({ by: ["customerId"], where: { customerId: { in: ids }, status: "CREDITED" }, _sum: { cents: true } }),
  ]);
  const total = await db.siteCustomer.count();
  return {
    total,
    customers: page.map((c) => ({
      id: c.id,
      email: c.email,
      name: c.name,
      status: c.closedAt ? "Closed" : c.frozenAt ? "Frozen" : "Active",
      createdAt: c.createdAt.toISOString(),
      balanceBits: wallets.find((w) => w.customerId === c.id)?.balance ?? 0,
      packsOpened: opens.find((o) => o.customerId === c.id)?._count._all ?? 0,
      packBits: opens.find((o) => o.customerId === c.id)?._sum.priceBits ?? 0,
      vaultCards: vault.find((v) => v.ownerId === c.id)?._count._all ?? 0,
      toppedUpCents: topups.find((t) => t.customerId === c.id)?._sum.cents ?? 0,
    })),
    next: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
  };
}
