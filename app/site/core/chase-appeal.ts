/**
 * Chase appeal (Trevor, Dec 14 2026: "I don't think the legend cards are good for a top chase mythic ... even if
 * something is more expensive it doesn't necessarily mean it's more desirable"; "Those three top chases we see really
 * dictate what people spend on that pack, so having the most desirable cards there should be priority for the top 3").
 *
 * A rough, explainable desirability grade for a card, used only to choose which cards headline a pack:
 *   2 = Hot: a fan-favorite Pokémon, or a classic chase printing (Shining, Gold Star, 1st Edition).
 *   1 = Normal: everything else.
 *   0 = Low: never a headline chase: LEGEND halves (HeartGold & SoulSilver era two-card LEGENDs, one half alone),
 *       BREAK cards, Energy cards.
 * It never changes a card's value, tier, odds or which pack it may be in; Mythic refills and Grail Escape skip Low
 * cards, Mythic refills pick the hottest card that fits, and the pack tiles show Hot Legendary+ cards in their top 3.
 * SITE_CHASE_FAVORITES (comma list) adds favorites; SITE_CHASE_LOW (comma list of name words) adds Low words.
 */
export type AppealCard = { name?: string | null; title?: string | null; setName?: string | null; set?: string | null; finish?: string | null; printing?: string | null; kind?: string | null };
export type Appeal = 0 | 1 | 2;

const FAVORITES = [
  // Kanto and all-time favorites
  "Charizard", "Charmander", "Charmeleon", "Pikachu", "Raichu", "Blastoise", "Squirtle", "Venusaur", "Bulbasaur", "Mewtwo", "Mew",
  "Gengar", "Haunter", "Gastly", "Dragonite", "Dratini", "Dragonair", "Gyarados", "Snorlax", "Lapras", "Eevee", "Vaporeon", "Jolteon",
  "Flareon", "Alakazam", "Machamp", "Ninetales", "Arcanine", "Jigglypuff", "Psyduck", "Slowpoke", "Ditto", "Clefairy", "Kangaskhan",
  "Scyther", "Aerodactyl", "Articuno", "Zapdos", "Moltres", "Nidoking", "Magikarp", "Cubone", "Lugia", "Ho-Oh",
  // Eeveelutions and Johto
  "Espeon", "Umbreon", "Leafeon", "Glaceon", "Sylveon", "Typhlosion", "Feraligatr", "Meganium", "Celebi", "Tyranitar", "Suicune",
  "Entei", "Raikou", "Scizor", "Ampharos", "Togepi", "Pichu", "Mareep", "Houndoom", "Misdreavus", "Murkrow", "Heracross",
  // Hoenn to Paldea favorites
  "Rayquaza", "Kyogre", "Groudon", "Latios", "Latias", "Jirachi", "Deoxys", "Gardevoir", "Ralts", "Blaziken", "Sceptile", "Swampert",
  "Absol", "Metagross", "Salamence", "Milotic", "Flygon", "Lucario", "Garchomp", "Gible", "Giratina", "Dialga", "Palkia", "Arceus",
  "Darkrai", "Shaymin", "Infernape", "Gallade", "Victini", "Zoroark", "Zorua", "Reshiram", "Zekrom", "Kyurem", "Hydreigon", "Greninja",
  "Froakie", "Xerneas", "Yveltal", "Mimikyu", "Decidueye", "Lycanroc", "Necrozma", "Solgaleo", "Lunala", "Marshadow", "Zeraora",
  "Zacian", "Zamazenta", "Eternatus", "Dragapult", "Toxtricity", "Calyrex", "Duraludon", "Koraidon", "Miraidon", "Terapagos",
  "Ogerpon", "Iron Valiant", "Roaring Moon", "Ceruledge", "Armarouge", "Gholdengo", "Tinkaton", "Meowscarada", "Skeledirge",
  "Quaquaval", "Sprigatito", "Fuecoco", "Quaxly", "Pecharunt",
  // Fan-favorite trainers (their Special Illustration and full-art cards are chases in their own right)
  "Lillie", "Iono", "Erika", "Misty", "Cynthia", "Marnie", "N's", "Sabrina", "Rosa", "Acerola", "Serena",
];
const LOW_WORDS = ["BREAK", "Energy"];

const list = (raw: string | undefined) => (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (words: string[]) => new RegExp(`(?:^|[^A-Za-z])(?:${words.map(esc).join("|")})(?![a-z])`, "i");

let cache: { key: string; fav: RegExp; low: RegExp } | null = null;
function patterns(env: NodeJS.ProcessEnv) {
  const key = `${env.SITE_CHASE_FAVORITES ?? ""}|${env.SITE_CHASE_LOW ?? ""}`;
  if (cache?.key !== key) cache = { key, fav: wordRe([...FAVORITES, ...list(env.SITE_CHASE_FAVORITES)]), low: wordRe([...LOW_WORDS, ...list(env.SITE_CHASE_LOW)]) };
  return cache;
}

/** HeartGold & SoulSilver era LEGEND halves ("Raikou & Suicune Legend (Top)", "Entei & Raikou LEGEND"). */
export const isLegendHalf = (name: string) => /\blegend\b/i.test(name) && /(&|\(top\)|\(bottom\)|\btop\b|\bbottom\b)/i.test(name);

export function chaseAppeal(c: AppealCard, env: NodeJS.ProcessEnv = process.env): Appeal {
  if (c.kind && c.kind !== "card") return 1; // slabs and sealed keep their usual place
  const name = String(c.name ?? c.title ?? "");
  const { fav, low } = patterns(env);
  if (isLegendHalf(name) || low.test(name)) return 0;
  const finish = String(c.finish ?? c.printing ?? "");
  if (fav.test(name)) return 2;
  if (/\bshining\b/i.test(name) || /(?:☆|\bstar\b)/i.test(name) || /1st edition/i.test(finish)) return 2;
  return 1;
}
