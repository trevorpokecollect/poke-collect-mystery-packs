// Draft site only (start-cardbit-draft.sh, DRAFT_SEED_MAILDAY=<shipmentId>,<ISO deliveredAt>): marks one shipment DELIVERED on
// the forked draft database, as it already is on live (the fork predates the delivery), so the automatic Mail Day flow can be
// tested end to end. Only moves a shipment that is not DELIVERED yet. Never run on live: the draft start script refuses it.
import { PrismaClient } from "@prisma/client";

const [id, at] = String(process.env.DRAFT_SEED_MAILDAY || "").split(",");
if (id && at && !Number.isNaN(Date.parse(at))) {
  const db = new PrismaClient();
  try {
    const r = await db.siteShipment.updateMany({ where: { id, status: { not: "DELIVERED" } }, data: { status: "DELIVERED", trackingStatus: "DELIVERED", deliveredAt: new Date(at) } });
    console.log(`Draft: Mail Day test shipment ${id} delivered (${r.count} changed).`);
  } finally {
    await db.$disconnect();
  }
}
