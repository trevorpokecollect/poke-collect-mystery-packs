// Draft site only (start-cardbit-draft.sh, DRAFT_SEED_EXPORT=<customer email>): gives that draft test account 6 Vault cards and
// two shipments (one waiting to ship with 4 cards, one delivered with 3) so the Collectr export's My Vault / per-shipment
// choice (Dec 15 2026) can be checked on the draft. Takes unowned Card Shop copies from the forked draft database. Runs once
// per account (shipment keys draft-export:<email>:*). Never run on live: the draft start script refuses it.
import { PrismaClient } from "@prisma/client";

const email = String(process.env.DRAFT_SEED_EXPORT || "").trim().toLowerCase();
if (email) {
  const db = new PrismaClient();
  try {
    const c = await db.siteCustomer.findUnique({ where: { email } });
    const done = c && (await db.siteShipment.count({ where: { idempotencyKey: { startsWith: `draft-export:${email}:` } } }));
    if (c && !done) {
      const free = await db.siteCopy.findMany({
        where: { status: "FOR_SALE", ownerId: null, restockId: null, kind: "card", tcgplayerId: { not: null }, demo: false },
        orderBy: { createdAt: "desc" }, take: 13, select: { id: true, title: true, image: true, slot: true, pocket: true },
      });
      if (free.length === 13) {
        const ship = (status, k, list, extra = {}) => db.siteShipment.create({ data: {
          customerId: c.id, status, toName: "Draft Test", toEmail: email, toAddress: { name: "Draft Test", street1: "1 Test St", city: "Madison", state: "AL", zip: "35758", country: "US" },
          cardCount: list.length, feeKind: "FREE", idempotencyKey: `draft-export:${email}:${k}`, processBy: new Date(Date.now() + 48 * 3600e3), ...extra,
          items: { create: list.map((x) => ({ copyId: x.id, title: x.title, image: x.image, slot: x.slot, pocket: x.pocket })) },
        } });
        const a = await ship("PAID", "a", free.slice(6, 10));
        const b = await ship("DELIVERED", "b", free.slice(10, 13), { createdAt: new Date(Date.now() - 6 * 86400e3), shippedAt: new Date(Date.now() - 5 * 86400e3), deliveredAt: new Date(Date.now() - 2 * 86400e3) });
        await db.siteCopy.updateMany({ where: { id: { in: free.slice(0, 6).map((x) => x.id) } }, data: { ownerId: c.id, status: "VAULTED" } });
        await db.siteCopy.updateMany({ where: { id: { in: free.slice(6, 10).map((x) => x.id) } }, data: { ownerId: c.id, status: "SHIP_LOCKED", orderId: a.id } });
        await db.siteCopy.updateMany({ where: { id: { in: free.slice(10, 13).map((x) => x.id) } }, data: { ownerId: c.id, status: "SHIPPED", orderId: b.id } });
        console.log(`Draft: export test cards seeded for ${email}.`);
      }
    }
  } finally {
    await db.$disconnect();
  }
}
