// F3 Pokédex + themed collections (Trevor chose Nov 30 2026: collectors rarely hold whole sets, so collection
// progress is by Pokémon species, and short themed collections pay badges through Missions).
//
// - A card counts for every species named in it ("Pikachu & Zekrom-GX" counts both). Trainers and Energy name
//   no species and don't count.
// - Entries are stored (SiteDexEntry) and never removed: selling back or shipping a card keeps its entry.
// - Pack openings and Card Shop buys register as they happen. The catch-up sync skips staff-reversed openings.
import type { Prisma, PrismaClient } from "@prisma/client";
import { SPECIES } from "./species";
import { badgeArt } from "./badge-art";

type Db = PrismaClient | Prisma.TransactionClient;

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/♀/g, " f ")
    .replace(/♂/g, " m ")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/'s\b/g, " ") // "Misty's Psyduck" -> "misty psyduck"
    .replace(/[^a-z0-9']+/g, " ")
    .replace(/'/g, "")
    .trim();

// normalized species name -> Dex number; names run 1 to 3 words ("Tapu Koko", "Mr. Mime", "Mime Jr.").
const BY_NAME = new Map<string, number>();
let LONGEST = 1;
SPECIES.forEach((name, i) => {
  const key = norm(name);
  BY_NAME.set(key, i + 1);
  LONGEST = Math.max(LONGEST, key.split(" ").length);
});
// Card spellings that differ from the species list.
const ALIASES: Record<string, number> = { "nidoran f": 29, "nidoran m": 32, "flabebe": 669, "type null": 772 };
for (const [k, v] of Object.entries(ALIASES)) BY_NAME.set(k, v);

// Words that make a name a Trainer or Energy card even if a species word appears in it.
const NOT_POKEMON = /\b(energy|ball|bag|candy|research|stadium|tool|potion|switch|catcher|belt|cape|helmet|supporter|doll|fossil|lure|incense|ticket|pass|center|scramble|tm|technical machine)\b/;

/** Dex numbers of the species a card names (none for Trainers and Energy). */
export function speciesOf(cardName: string): number[] {
  const n = norm(cardName);
  if (!n || NOT_POKEMON.test(n)) return [];
  const words = n.split(" ");
  const found: number[] = [];
  for (let i = 0; i < words.length; ) {
    let hit = 0, len = 0;
    for (let l = Math.min(LONGEST, words.length - i); l >= 1; l--) {
      const dex = BY_NAME.get(words.slice(i, i + l).join(" "));
      if (dex) { hit = dex; len = l; break; }
    }
    if (hit) { if (!found.includes(hit)) found.push(hit); i += len; }
    else i++;
  }
  return found;
}

export const speciesName = (dex: number) => SPECIES[dex - 1] ?? "";
export const DEX_SIZE = SPECIES.length;

/** Short themed collections. Completing one pays its badge through Missions (missions.server.ts). */
export const COLLECTIONS: { id: string; title: string; badge: string; dex: number[] }[] = [
  { id: "eeveelutions", title: "Eeveelutions", badge: "Eevee Family", dex: [133, 134, 135, 136, 196, 197, 470, 471, 700] },
  { id: "kanto-starters", title: "Kanto Starters", badge: "Kanto Starter Trainer", dex: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
  { id: "pikachu-line", title: "Pikachu Line", badge: "Electric Friends", dex: [172, 25, 26] },
  { id: "legendary-birds", title: "Legendary Birds", badge: "Bird Keeper", dex: [144, 145, 146] },
  { id: "legendary-beasts", title: "Legendary Beasts", badge: "Beast Tracker", dex: [243, 244, 245] },
  { id: "tower-duo", title: "Tower Duo", badge: "Tower Climber", dex: [249, 250] },
  { id: "weather-trio", title: "Weather Trio", badge: "Storm Chaser", dex: [382, 383, 384] },
  { id: "mew-mewtwo", title: "Mew & Mewtwo", badge: "Genetic Pair", dex: [151, 150] },
  { id: "gengar-line", title: "Ghost Gang", badge: "Ghost Gang", dex: [92, 93, 94] },
  { id: "dragonite-line", title: "Dratini Line", badge: "Dragon Tamer", dex: [147, 148, 149] },
  // Dec 4 2026 (Trevor: "a lot more ... pokedex achievements"): more short themed collections, listed by species name
  // and checked against the species list when this file loads (a typo throws instead of making an unfinishable badge).
  ...([
    ["johto-starters", "Johto Starters", "Johto Starter Trainer", "Chikorita Bayleef Meganium Cyndaquil Quilava Typhlosion Totodile Croconaw Feraligatr"],
    ["hoenn-starters", "Hoenn Starters", "Hoenn Starter Trainer", "Treecko Grovyle Sceptile Torchic Combusken Blaziken Mudkip Marshtomp Swampert"],
    ["sinnoh-starters", "Sinnoh Starters", "Sinnoh Starter Trainer", "Turtwig Grotle Torterra Chimchar Monferno Infernape Piplup Prinplup Empoleon"],
    ["unova-starters", "Unova Starters", "Unova Starter Trainer", "Snivy Servine Serperior Tepig Pignite Emboar Oshawott Dewott Samurott"],
    ["kalos-starters", "Kalos Starters", "Kalos Starter Trainer", "Chespin Quilladin Chesnaught Fennekin Braixen Delphox Froakie Frogadier Greninja"],
    ["alola-starters", "Alola Starters", "Alola Starter Trainer", "Rowlet Dartrix Decidueye Litten Torracat Incineroar Popplio Brionne Primarina"],
    ["galar-starters", "Galar Starters", "Galar Starter Trainer", "Grookey Thwackey Rillaboom Scorbunny Raboot Cinderace Sobble Drizzile Inteleon"],
    ["paldea-starters", "Paldea Starters", "Paldea Starter Trainer", "Sprigatito Floragato Meowscarada Fuecoco Crocalor Skeledirge Quaxly Quaxwell Quaquaval"],
    ["lake-guardians", "Lake Guardians", "Lakeside Watcher", "Uxie|Mesprit|Azelf"],
    ["creation-trio", "Creation Trio", "Time and Space", "Dialga|Palkia|Giratina"],
    ["eon-duo", "Eon Duo", "Jet Stream", "Latias|Latios"],
    ["regi-titans", "Legendary Titans", "Titan Keeper", "Regirock|Regice|Registeel|Regigigas|Regieleki|Regidrago"],
    ["swords-of-justice", "Swords of Justice", "Sworn Guardian", "Cobalion|Terrakion|Virizion|Keldeo"],
    ["forces-of-nature", "Forces of Nature", "Wind Rider", "Tornadus|Thundurus|Landorus|Enamorus"],
    ["tao-trio", "Tao Trio", "Truth and Ideals", "Reshiram|Zekrom|Kyurem"],
    ["kalos-legends", "Kalos Legends", "Life and Order", "Xerneas|Yveltal|Zygarde"],
    ["island-guardians", "Island Guardians", "Island Keeper", "Tapu Koko|Tapu Lele|Tapu Bulu|Tapu Fini"],
    ["sun-moon-line", "Sun and Moon", "Eclipse", "Cosmog|Cosmoem|Solgaleo|Lunala|Necrozma"],
    ["galar-heroes", "Heroes of Galar", "Sword and Shield", "Zacian|Zamazenta|Eternatus"],
    ["treasures-of-ruin", "Treasures of Ruin", "Ruin Seeker", "Wo-Chien|Chien-Pao|Ting-Lu|Chi-Yu"],
    ["paldea-legends", "Paldea Legends", "Past and Future", "Koraidon|Miraidon"],
    ["mythicals", "Mythical Wonders", "Myth Seeker", "Celebi|Jirachi|Deoxys|Manaphy|Darkrai|Shaymin|Arceus|Victini"],
    ["pseudo-legends", "Pseudo Legends", "Dragon Master", "Dragonite|Tyranitar|Salamence|Metagross|Garchomp|Hydreigon|Goodra|Kommo-o|Dragapult|Baxcalibur"],
    ["tyranitar-line", "Larvitar Line", "Mountain Mover", "Larvitar|Pupitar|Tyranitar"],
    ["garchomp-line", "Gible Line", "Land Shark", "Gible|Gabite|Garchomp"],
    ["pika-pals", "Pika Pals", "Spark Squad", "Plusle|Minun|Pachirisu|Emolga|Dedenne|Togedemaru|Morpeko|Pawmi"],
    ["kanto-fossils", "Kanto Fossils", "Fossil Hunter", "Omanyte|Omastar|Kabuto|Kabutops|Aerodactyl"],
    ["glow-up", "Splash to Storm", "Glow Up", "Magikarp|Gyarados"],
    ["big-sleep", "Big Appetite", "Big Sleep", "Munchlax|Snorlax"],
    ["aura-bond", "Aura Pair", "Aura Bond", "Riolu|Lucario"],
    ["ralts-line", "Ralts Line", "Psychic Grace", "Ralts|Kirlia|Gardevoir|Gallade"],
  ] as const).map(([id, title, badge, names]) => ({ id, title, badge, dex: (names.includes("|") ? names.split("|") : names.split(" ")).map(dexOf) })),
];

/** Dex number for an exact species name (throws on a typo, so a collection can always be finished). */
function dexOf(name: string): number {
  const n = BY_NAME.get(norm(name));
  if (!n) throw new Error("Unknown species in a Pokédex collection: " + name);
  return n;
}

/** Generations by National Dex range, with region names for the Regions achievements. */
export const GENERATIONS: { gen: number; region: string; from: number; to: number }[] = [
  { gen: 1, region: "Kanto", from: 1, to: 151 }, { gen: 2, region: "Johto", from: 152, to: 251 }, { gen: 3, region: "Hoenn", from: 252, to: 386 },
  { gen: 4, region: "Sinnoh", from: 387, to: 493 }, { gen: 5, region: "Unova", from: 494, to: 649 }, { gen: 6, region: "Kalos", from: 650, to: 721 },
  { gen: 7, region: "Alola", from: 722, to: 809 }, { gen: 8, region: "Galar", from: 810, to: 905 }, { gen: 9, region: "Paldea", from: 906, to: 1025 },
];

/**
 * Register every species the customer holds now or pulled from a pack that wasn't reversed. Idempotent.
 * Called from the Pokédex/Missions view; pack openings and Card Shop buys also register as they happen.
 */
export async function syncDex(db: Db, customerId: string) {
  const reversed = await db.siteOpening.findMany({ where: { customerId, reversedAt: { not: null } }, select: { id: true } });
  const skip = new Set(reversed.map((o) => o.id));
  const copies = await db.siteCopy.findMany({
    where: { OR: [{ ownerId: customerId }, { openingId: { in: (await db.siteOpening.findMany({ where: { customerId, reversedAt: null }, select: { id: true } })).map((o) => o.id) } }], demo: false },
    select: { id: true, name: true, openingId: true, kind: true },
    take: 20000,
  });
  return registerCopies(db, customerId, copies.filter((c) => !c.openingId || !skip.has(c.openingId)));
}

/** Add Pokédex entries for these copies (skips species already registered). Returns how many were new. */
export async function registerCopies(db: Db, customerId: string, copies: { id: string; name: string; kind?: string | null }[]) {
  const rows = new Map<number, string>();
  // Sealed product (Holiday Mystery Box, Dec 6 2026) isn't a card, so it never fills a Pokédex entry. Slabs do.
  for (const c of copies) if (c.kind !== "sealed") for (const dex of speciesOf(c.name)) if (!rows.has(dex)) rows.set(dex, c.id);
  if (!rows.size) return 0;
  const r = await db.siteDexEntry.createMany({ data: [...rows].map(([dex, copyId]) => ({ customerId, dex, copyId })), skipDuplicates: true });
  return r.count;
}

/** The customer's Pokédex: registered Dex numbers and each themed collection's progress. */
export async function dexView(db: Db, customerId: string) {
  const entries = await db.siteDexEntry.findMany({ where: { customerId }, select: { dex: true, createdAt: true, copyId: true }, orderBy: { dex: "asc" } });
  const have = new Set(entries.map((e) => e.dex));
  // Entry pictures (Trevor, Dec 1 2026): the customer's own card scan for that species, never official Pokémon artwork.
  // Prefer the highest-value copy they hold now; else the copy that first registered it. Only the image is returned, never a value.
  const pics = await entryImages(db, customerId, entries.map((e) => e.copyId).filter((id): id is string => !!id));
  return {
    size: DEX_SIZE,
    count: have.size,
    entries: entries.map((e) => ({ dex: e.dex, name: speciesName(e.dex), at: e.createdAt.toISOString(), image: pics.held.get(e.dex) ?? (e.copyId ? pics.first.get(e.copyId) : undefined) ?? null })),
    gens: GENERATIONS.map((g) => ({ gen: g.gen, region: g.region, total: g.to - g.from + 1, have: entries.filter((e) => e.dex >= g.from && e.dex <= g.to).length })),
    collections: COLLECTIONS.map((c) => ({
      id: c.id,
      title: c.title,
      badge: c.badge,
      total: c.dex.length,
      have: c.dex.filter((d) => have.has(d)).length,
      members: c.dex.map((d) => ({ dex: d, name: speciesName(d), have: have.has(d) })),
    })),
  };
}

const HELD = ["VAULTED", "SHIP_LOCKED", "SHIPPED"];
async function entryImages(db: Db, customerId: string, firstCopyIds: string[]) {
  const copies = await db.siteCopy.findMany({
    where: { demo: false, kind: { not: "sealed" }, image: { not: null }, OR: [{ ownerId: customerId, status: { in: HELD } }, { id: { in: firstCopyIds } }] },
    select: { id: true, name: true, image: true, status: true, ownerId: true, retailBits: true },
    take: 20000,
  });
  const held = new Map<number, string>(), best = new Map<number, number>(), first = new Map<string, string>();
  for (const c of copies) {
    if (!c.image) continue;
    first.set(c.id, c.image);
    if (c.ownerId !== customerId || !HELD.includes(c.status)) continue;
    for (const dex of speciesOf(c.name)) {
      const v = c.retailBits ?? 0;
      if (!held.has(dex) || v > (best.get(dex) ?? -1)) { held.set(dex, c.image); best.set(dex, v); }
    }
  }
  return { held, first };
}

/**
 * Light Pokédex summary for the My Vault entry tile (no catch-up sync, no per-species list): the count, the
 * three newest entries that have one of the customer's own card scans, and their badges (count + newest five pictures).
 */
export async function dexSummary(db: Db, customerId: string) {
  const [count, recent, badges] = await Promise.all([
    db.siteDexEntry.count({ where: { customerId } }),
    db.siteDexEntry.findMany({ where: { customerId, copyId: { not: null } }, select: { dex: true, copyId: true }, orderBy: { createdAt: "desc" }, take: 12 }),
    db.siteMissionClaim.findMany({ where: { customerId, NOT: { missionId: { contains: ":" } } }, select: { missionId: true }, orderBy: { claimedAt: "desc" } }), // ":" = Daily/Weekly claims (no badge)
  ]);
  const ids = recent.map((r) => r.copyId).filter((id): id is string => !!id);
  const copies = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids }, demo: false, image: { not: null } }, select: { id: true, image: true } }) : [];
  const img = new Map(copies.map((c) => [c.id, c.image as string]));
  const pics = recent.flatMap((r) => (r.copyId && img.has(r.copyId) ? [{ name: speciesName(r.dex), image: img.get(r.copyId)! }] : [])).slice(0, 3);
  const shelf = badges.flatMap((b) => { const art = badgeArt(b.missionId); return art ? [art] : []; }).slice(0, 5);
  return { count, size: DEX_SIZE, recent: pics, badges: badges.length, badgeArt: shelf };
}
