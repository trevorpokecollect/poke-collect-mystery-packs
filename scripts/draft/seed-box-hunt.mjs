// Draft site only (start-cardbit-draft.sh, DRAFT_SEED_BOX_HUNT=on): copies of the sealed booster boxes Trevor listed in Card
// Broker for the Dec 15 2026 Box Hunt (same products, prices and Sell Back), in Drafts, so SITE_BOX_HUNT can be previewed
// on the forked draft database (the fork predates the listing). sealedType is left empty like a Card Broker sealed listing,
// so the "Booster Box" name decides. The Dec 15 morning sample boxes (draft-boxhunt-1..3) and their holds go back to Drafts.
// Fixed ids, safe to run on every start. Never run on live: the draft start script refuses the live environment.
import { PrismaClient } from "@prisma/client";

const PRODUCTS = [
  { tcg: 236258, n: 1, name: "Chilling Reign Booster Box", set: "SWSH06: Chilling Reign", lang: "English", bits: 49_595, sell: 44_636 },
  { tcg: 692939, n: 3, name: "Pitch Black Booster Box", set: "ME05: Pitch Black", lang: "English", bits: 18_495, sell: 16_646 },
  { tcg: 712094, n: 3, name: "Delta Reign Booster Box", set: "ME06: Delta Reign", lang: "English", bits: 18_395, sell: 16_556 },
  { tcg: 718620, n: 3, name: "MEGA Expansion 30th Celebration Booster Box", set: "M6a: MEGA Expansion 30th Celebration", lang: "Japanese", bits: 16_095, sell: 14_486 },
  { tcg: 735156, n: 5, name: "Aura Seeker Booster Box", set: "M7: Aura Seeker", lang: "Japanese", bits: 7_995, sell: 7_196 },
];
const db = new PrismaClient();
try {
  // the morning's sample boxes leave the pool (the old draft event is gone from SITE_BOX_HUNT)
  await db.siteCopy.updateMany({ where: { id: { in: ["draft-boxhunt-1", "draft-boxhunt-2", "draft-boxhunt-3"] }, status: "POOLED" }, data: { status: "DRAFT", packId: null, restockId: null } });
  await db.siteCopy.updateMany({ where: { restockId: { startsWith: "grail-escape:spotlight-hold:draft-box-hunt-1-" } }, data: { restockId: null } });
  const ids = [];
  let k = 0;
  for (const b of PRODUCTS) {
    const key = "sealed:tcg:" + b.tcg;
    for (let i = 0; i < b.n; i++) {
      const id = "draft-realbox-" + ++k;
      ids.push(id);
      const data = {
        receiptKey: "draft:realbox:" + id, printingKey: key, title: b.name, game: "pokemon", setName: b.set, number: "Sealed", name: b.name,
        finish: "Sealed", language: b.lang, condition: "Sealed", lookKey: key, faceKey: key, status: "DRAFT", retailBits: b.bits,
        image: `https://product-images.tcgplayer.com/fit-in/1000x1000/${b.tcg}.jpg`, kind: "sealed", tcgplayerId: b.tcg, weightOz: 22,
      };
      if (!(await db.siteCopy.findUnique({ where: { id } }))) await db.siteCopy.create({ data: { id, ...data } });
    }
    const pkey = key + "|sealed";
    await db.sitePrice.upsert({ where: { printingKey: pkey }, create: { printingKey: pkey, retailBits: b.bits, buybackBits: b.sell, source: "draft" }, update: { retailBits: b.bits, buybackBits: b.sell } });
  }
  console.log("Draft: Box Hunt boxes ready (" + ids.join(",") + ").");
} catch (e) {
  console.error("Draft: Box Hunt seed skipped:", e.message);
} finally {
  await db.$disconnect();
}
