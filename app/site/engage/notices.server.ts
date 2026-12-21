// F12 notification bell (Trevor, Nov 30 2026): one inbox per customer for their own updates (shipments, Want List
// restocks, missions, referrals, events). Nothing here emails anyone; it's just there when they visit.
// Every notice has a dedupeKey, so a retried job or a replay never adds it twice.
import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export type NoticeInput = { kind: string; title: string; body?: string | null; href?: string | null; dedupeKey: string; at?: Date };

export async function addNotice(db: Db, customerId: string, n: NoticeInput) {
  const key = `${customerId}:${n.dedupeKey}`.slice(0, 190);
  try {
    return await db.siteNotice.create({
      data: {
        customerId,
        kind: n.kind.slice(0, 24),
        title: n.title.slice(0, 140),
        body: n.body ? n.body.slice(0, 400) : null,
        href: n.href && n.href.startsWith("/") ? n.href.slice(0, 300) : null,
        dedupeKey: key,
        ...(n.at ? { createdAt: n.at } : {}),
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return null; // already noticed
    throw err;
  }
}

/**
 * The customer's latest notices (newest first) and how many are unread.
 * Every unread notice is in the list too, even past the newest `take` (Dec 21 2026: a Want List restock burst of 40+
 * alerts pushed 3 older unread notices below the newest 30, so opening the bell never showed or cleared them and the
 * badge stuck at 3). Unread rows are capped at 50; past that the bell marks everything read on open.
 */
export async function listNotices(db: Db, customerId: string, take = 30) {
  const n = Math.min(Math.max(take, 1), 50);
  const [latest, unreadRows, unread] = await Promise.all([
    db.siteNotice.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: n }),
    db.siteNotice.findMany({ where: { customerId, readAt: null }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.siteNotice.count({ where: { customerId, readAt: null } }),
  ]);
  const seen = new Set(latest.map((r) => r.id));
  const rows = [...latest, ...unreadRows.filter((r) => !seen.has(r.id))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return {
    unread,
    notices: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, href: r.href, read: !!r.readAt, at: r.createdAt.toISOString() })),
  };
}

/** Mark the customer's notices read (all, or the listed ids). Only ever touches their own rows. */
export async function markNoticesRead(db: Db, customerId: string, ids?: string[]) {
  const where: Prisma.SiteNoticeWhereInput = { customerId, readAt: null };
  if (ids?.length) where.id = { in: ids.slice(0, 100) };
  const r = await db.siteNotice.updateMany({ where, data: { readAt: new Date() } });
  return r.count;
}
