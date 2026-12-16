// Draft site only (start-cardbit-draft.sh, DRAFT_SEED_EVENTS=<ISO start>,<ISO end>): puts tonight's Gold Pack Sale (5% off)
// and Gold Double XP on the forked draft database for a dress rehearsal before they start on live (Dec 16 2026). Upserts
// two rows with draft_ ids, so a restart only moves their times. Never run on live: the draft start script refuses it.
import { PrismaClient } from "@prisma/client";

const [a, b] = String(process.env.DRAFT_SEED_EVENTS || "").split(",");
if (a && b && !Number.isNaN(Date.parse(a)) && !Number.isNaN(Date.parse(b))) {
  const db = new PrismaClient();
  const startsAt = new Date(a), endsAt = new Date(b);
  const rows = [
    { id: "draft_gold_sale_rehearsal", kind: "pack_sale", title: "Gold Pack Sale", multiplier: 5, packId: "gold" },
    { id: "draft_gold_2xp_rehearsal", kind: "double_xp", title: "Gold Pack Double XP", multiplier: 2, packId: "gold" },
    { id: "draft_sparks_rehearsal", kind: "double_sparks", title: "Day 3: Double Sparks", multiplier: 2, packId: null },
    { id: "draft_topup_spin_rehearsal", kind: "topup_spin", title: "Free Pack Spin", multiplier: 20, capBits: 500, packId: null },
  ];
  try {
    for (const r of rows) await db.siteEvent.upsert({ where: { id: r.id }, update: { startsAt, endsAt }, create: { ...r, startsAt, endsAt, createdBy: "draft rehearsal" } });
    console.log(`Draft: rehearsal events ${startsAt.toISOString()} - ${endsAt.toISOString()}.`);
  } finally {
    await db.$disconnect();
  }
}
