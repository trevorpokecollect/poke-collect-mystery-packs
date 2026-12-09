// Pack tags (Trevor, Dec 9 2026): the chips under a pack's title (Pokémon, Modern, EN, JP ...). Staff pick them per pack in
// Card Broker Pool Rules; a pack with none picked shows its default set (packCategories in cardbit-storefront.js).
// Slab packs add graders and card types; sealed packs add product types. The new tags are text-only chips (no icons). Keep this list in the same
// order and spelling as categoryDefs in public/site/assets/cardbit-storefront.js (pack-tags.test.ts checks).
export const PACK_TAG_GROUPS = ["General", "Graders", "Card Types", "Sealed Products"] as const;
export type PackTagGroup = (typeof PACK_TAG_GROUPS)[number];

export const PACK_TAGS: { key: string; label: string; group: PackTagGroup }[] = [
  { key: "pokemon", label: "Pokémon", group: "General" },
  { key: "modern", label: "Modern", group: "General" },
  { key: "vintage", label: "Vintage", group: "General" },
  { key: "english", label: "English", group: "General" },
  { key: "japanese", label: "Japanese", group: "General" },
  { key: "psa", label: "PSA", group: "Graders" },
  { key: "cgc", label: "CGC", group: "Graders" },
  { key: "bgs", label: "BGS", group: "Graders" },
  { key: "tag", label: "TAG", group: "Graders" },
  { key: "sgc", label: "SGC", group: "Graders" },
  { key: "ace", label: "ACE", group: "Graders" },
  { key: "holo", label: "Holo", group: "Card Types" },
  { key: "reverse-holo", label: "Reverse Holo", group: "Card Types" },
  { key: "full-art", label: "Full Art", group: "Card Types" },
  { key: "alt-art", label: "Alt Art", group: "Card Types" },
  { key: "illustration-rare", label: "Illustration Rare", group: "Card Types" },
  { key: "special-illustration-rare", label: "Special Illustration Rare", group: "Card Types" },
  { key: "secret-rare", label: "Secret Rare", group: "Card Types" },
  { key: "first-edition", label: "1st Edition", group: "Card Types" },
  { key: "promo", label: "Promo", group: "Card Types" },
  { key: "booster-packs", label: "Booster Packs", group: "Sealed Products" },
  { key: "booster-boxes", label: "Booster Boxes", group: "Sealed Products" },
  { key: "elite-trainer-boxes", label: "Elite Trainer Boxes", group: "Sealed Products" },
  { key: "booster-bundles", label: "Booster Bundles", group: "Sealed Products" },
  { key: "collection-boxes", label: "Collection Boxes", group: "Sealed Products" },
  { key: "tins", label: "Tins", group: "Sealed Products" },
  { key: "blister-packs", label: "Blister Packs", group: "Sealed Products" },
];

const KEYS = PACK_TAGS.map((t) => t.key);

/** Saved tags in catalog order, unknown keys dropped. null/empty = the pack's default tags. */
export function packTags(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const picked = KEYS.filter((k) => raw.includes(k));
  return picked.length ? picked : null;
}

/** Validates a Pool Rules save. Throws a message naming the bad key. */
export function parsePackTags(raw: unknown): string[] | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (!Array.isArray(raw)) throw new Error("Pack Tags must be a list.");
  const bad = raw.find((k) => typeof k !== "string" || !KEYS.includes(k));
  if (bad !== undefined) throw new Error(`Unknown pack tag: ${String(bad)}.`);
  if (raw.length > 12) throw new Error("Pick 12 pack tags or fewer.");
  return packTags(raw);
}
