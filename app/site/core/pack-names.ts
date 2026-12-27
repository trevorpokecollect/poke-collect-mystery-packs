// Pack names in messages staff read (Trevor, Dec 26 2026: the safety check emails "are using the old pack names like
// prism which don't exist"). Pack ids (cobalt, prism, ember, amethyst...) date from the first lineup and stay as they are
// in the code and the database. A message for a person names the pack by its title (SitePack.title, the same name the
// shop and Card Broker's Pools show), so a new or renamed pack reads right everywhere without a code change.
import type { PrismaClient } from "@prisma/client";

/** A pack id's current name; an id with no pack comes back unchanged. */
export type PackNamer = (id: string) => string;

export async function packNamer(db: Pick<PrismaClient, "sitePack">): Promise<PackNamer> {
  const titles = new Map((await db.sitePack.findMany({ select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  return (id) => titles.get(id) ?? id;
}

/** A logged pool move ("restock v12: added to prism pool") as staff should read it ("... added to Booster Pack pool").
 *  The log itself keeps the id: other code reads it. */
export function nameLoggedPacks(reason: string, name: PackNamer) {
  return reason
    .replace(/[a-z0-9-]+(?= pool\b)/g, (id) => name(id))
    .replace(/\b(held out of|back in) ([a-z0-9-]+)(?= (?:for|after) )/g, (_, move: string, id: string) => `${move} ${name(id)}`);
}
