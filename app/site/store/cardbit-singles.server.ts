/**
 * "Buy From Cardbit" in the Trade Market (Trevor, Dec 30 2026: the Trade Market replaces the Card Shop). The singles
 * Cardbit itself sells for Cardbits: only cards no pack can take, so the list is short and can be empty. It reads the
 * same shared catalog as the rest of the site; buying still happens on the card's own page (/shop/<id>), which
 * re-checks the price and the copy inside the purchase. Graded slabs staff put on sale are listed too (Trevor, Dec 31 2026),
 * each on its own with its grade.
 */
import type { PrismaClient } from "@prisma/client";
import { shopCatalog } from "./store.server";

const CAP = 500;

export async function cardbitSingles(db: PrismaClient) {
  const { singles } = await shopCatalog(db);
  return singles
    .filter((c) => c.available > 0 && c.priceBits != null)
    .sort((a, b) => b.priceBits! - a.priceBits! || a.name.localeCompare(b.name))
    .slice(0, CAP)
    .map((c) => ({ id: c.id, name: c.name, set: c.set, number: c.number, condition: c.condition, language: c.language, finish: c.printing, image: c.image, ...("grader" in c ? { grade: [c.grader, c.grade].filter(Boolean).join(" ") || "Graded Slab" } : {}), priceBits: c.priceBits!, available: c.available }));
}
