// Draft site only (start-cardbit-draft.sh, DRAFT_SEED_BOX_HUNT=on): three sealed booster boxes in Drafts so the Box Hunt
// (SITE_BOX_HUNT) can be previewed on the forked draft database. Fixed ids, safe to run on every start. Never run on live:
// the draft start script refuses the live environment and any database off its own private network.
import { PrismaClient } from "@prisma/client";

const BOXES = [
  { id: "draft-boxhunt-1", tcg: 610931, name: "Journey Together Booster Box", set: "SV09: Journey Together", bits: 22_395 },
  { id: "draft-boxhunt-2", tcg: 565606, name: "Surging Sparks Booster Box", set: "SV08: Surging Sparks", bits: 33_695 },
  { id: "draft-boxhunt-3", tcg: 624679, name: "Destined Rivals Booster Box", set: "SV10: Destined Rivals", bits: 40_995 },
];
const db = new PrismaClient();
try {
  for (const b of BOXES) {
    const key = "sealed:tcg:" + b.tcg;
    const data = {
      receiptKey: "draft:boxhunt:" + b.id, printingKey: key, title: b.name, game: "pokemon", setName: b.set, number: "", name: b.name,
      finish: "Sealed", language: "English", condition: "Near Mint", lookKey: key, faceKey: key, status: "DRAFT", retailBits: b.bits,
      image: `https://tcgplayer-cdn.tcgplayer.com/product/${b.tcg}_in_1000x1000.jpg`, kind: "sealed", sealedType: "Booster Box", tcgplayerId: b.tcg, weightOz: 22,
    };
    const have = await db.siteCopy.findUnique({ where: { id: b.id } });
    if (!have) await db.siteCopy.create({ data: { id: b.id, ...data } });
    // Sell Back offer (90% of the Cardbit price), as Card Broker's price sync would write it for a listed product.
    const pkey = key + "|near mint";
    await db.sitePrice.upsert({ where: { printingKey: pkey }, create: { printingKey: pkey, retailBits: b.bits, buybackBits: Math.round(b.bits * 0.9), source: "draft" }, update: {} });
  }
  console.log("Draft: Box Hunt sample boxes ready (" + BOXES.map((b) => b.id).join(", ") + ").");
} catch (e) {
  console.error("Draft: Box Hunt seed skipped:", e.message);
} finally {
  await db.$disconnect();
}
