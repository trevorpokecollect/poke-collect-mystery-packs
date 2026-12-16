// Draft site only (start-cardbit-draft.sh, DRAFT_SEED_PREVIEW_SESSION=<sha256 hex of a session token>): a signed-in
// preview account for phone/desktop screenshots of tonight's Free Pack Spin + Gold Rush (Dec 16 2026). The env holds
// only the hash; whoever has the token can browse the DRAFT as draft-preview@cardbit.test. It gets an age
// confirmation and one credited $20 top-up record (no Cardbits) at start, so its Free Pack Spin is ready.
// Never run on live: the draft start script refuses it.
import { PrismaClient } from "@prisma/client";

const hash = String(process.env.DRAFT_SEED_PREVIEW_SESSION || "");
if (/^[a-f0-9]{64}$/.test(hash)) {
  const db = new PrismaClient();
  try {
    const email = "draft-preview@cardbit.test";
    const c = (await db.siteCustomer.findUnique({ where: { email } })) ?? (await db.siteCustomer.create({ data: { email, name: "Preview" } }));
    await db.cardbitAgeConfirmation.upsert({ where: { shop_customerId: { shop: "cardbit-site", customerId: c.id } }, update: {}, create: { shop: "cardbit-site", customerId: c.id, source: "signup" } });
    await db.siteSession.upsert({ where: { id: hash }, update: { revokedAt: null, expiresAt: new Date(Date.now() + 2 * 864e5) }, create: { id: hash, customerId: c.id, expiresAt: new Date(Date.now() + 2 * 864e5) } });
    if (!(await db.siteTopup.findFirst({ where: { customerId: c.id, paymentId: "draft-preview-topup" } })))
      await db.siteTopup.create({ data: { customerId: c.id, baseBits: 2000, bonusBits: 0, cents: 2000, provider: "stripe", status: "CREDITED", paymentId: "draft-preview-topup", billingState: "TX", billingZip: "75001" } });
    console.log("Draft: preview account ready.");
  } finally {
    await db.$disconnect();
  }
}
