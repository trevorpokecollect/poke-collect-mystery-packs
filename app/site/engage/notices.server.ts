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

/** The customer's latest notices (newest first) and how many are unread. */
export async function listNotices(db: Db, customerId: string, take = 30) {
  const [rows, unread] = await Promise.all([
    db.siteNotice.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: Math.min(Math.max(take, 1), 50) }),
    db.siteNotice.count({ where: { customerId, readAt: null } }),
  ]);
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
