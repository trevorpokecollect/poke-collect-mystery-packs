// Pack Pass opening cosmetics (site only; Trevor approved the mockup Nov 25 2026, 11:26 PM CT).
// - Card sleeves: cover the not-yet-printed card in the member's own Signal Decode openings and the empty
//   result slots, like a matte sleeve on a real card. Pro and Ultimate get 4; Ultimate adds Gold Legendary.
// - Reveal effect: a burst in a Latch & the BitBots character's element when each card is decoded. It plays behind
//   and around the card. Default is the character of the member's icon; "off" turns it off.
// Looks only: never changes what is pulled, and nobody else's openings or the live pulls feed change.
// Art: scripts/site/emotes/make-sleeves.mjs -> public/site/img/pass/sleeves/.
import { levelCap, visibleIcons } from "../../lib/cardbit-levels";
import { passIcon } from "./pass-icons";

export const PASS_SLEEVES = [
  { id: "neon", name: "Neon", ultimate: false },
  { id: "holo", name: "Holo", ultimate: false },
  { id: "midnight", name: "Midnight", ultimate: false },
  { id: "circuit", name: "Pro Circuit", ultimate: false },
  { id: "gold", name: "Gold Legendary", ultimate: true },
] as const;
const SLEEVE = new Map<string, (typeof PASS_SLEEVES)[number]>(PASS_SLEEVES.map((s) => [s.id, s]));
export const sleeveUrl = (id: string) => `/site/img/pass/sleeves/${id}.svg`;

// Element and colors per character, matching scripts/site/emotes/characters.mjs (rim, accent, pop).
export const REVEAL_FX: Record<string, { element: string; colors: [string, string, string] }> = {
  latch: { element: "card", colors: ["#2EE6F0", "#2EE6F0", "#FFFFFF"] },
  "latch-gold": { element: "gold", colors: ["#FFC94D", "#FFC94D", "#FFF4C9"] },
  "latch-holo": { element: "holo", colors: ["#B98CFF", "#FF6FD8", "#7DF3EA"] },
  blazebit: { element: "fire", colors: ["#FF7A3D", "#FFB23D", "#FFE07A"] },
  driplink: { element: "water", colors: ["#3FA9FF", "#7FD3FF", "#E2F6FF"] },
  mossbit: { element: "grass", colors: ["#4BE07A", "#9BFF8A", "#FFB65C"] },
  zappix: { element: "electric", colors: ["#FFC93D", "#FFE14D", "#FFFFFF"] },
  cryobyte: { element: "ice", colors: ["#8FE3FF", "#CFF6FF", "#FFFFFF"] },
  glitchog: { element: "crystal", colors: ["#B26BFF", "#FF4DD2", "#4DE8FF"] },
  phantab: { element: "ghost", colors: ["#C7B4FF", "#E3D8FF", "#FFFFFF"] },
  nimbyte: { element: "wind", colors: ["#6FD3FF", "#BFF0FF", "#FFFFFF"] },
  wyrmware: { element: "dragon", colors: ["#FF4D6D", "#FF8A5C", "#FFD24D"] },
  // Wave 2 (Dec 4 2026)
  bouldrive: { element: "earth", colors: ["#D4B483", "#E8CFA8", "#7CFF8A"] },
  chirpix: { element: "sound", colors: ["#FF6FB5", "#FFB3DA", "#FFFFFF"] },
  gloopix: { element: "toxic", colors: ["#A6FF3D", "#D4FF7A", "#C77DFF"] },
  clickbug: { element: "bug", colors: ["#2FE0B0", "#8FF5E0", "#FF5C7A"] },
  punchkard: { element: "fighting", colors: ["#6C83FF", "#FFB65C", "#FFFFFF"] },
  gearbit: { element: "steel", colors: ["#9FB4CC", "#E3EAF5", "#4DE8FF"] },
  noctix: { element: "night", colors: ["#DCD4FF", "#FFD86B", "#FFFFFF"] },
  mindloop: { element: "psychic", colors: ["#E85CFF", "#F5A8FF", "#FFFFFF"] },
  "latch-shadow": { element: "shadow", colors: ["#FF3D5A", "#FF7A8A", "#FFFFFF"] },
  "latch-mythic": { element: "mythic", colors: ["#FFB65C", "#4057F5", "#FAF8F3"] },
  // Holiday Tree (Dec 2026)
  baublebit: { element: "ice", colors: ["#FF5466", "#FFD36B", "#FFFFFF"] },
  // Round 3: mission and Pack Pass BitBots (Dec 12 2026).
  ripsnap: { element: "card", colors: ["#3DE6B0", "#9BFFE0", "#FFFFFF"] },
  hoardrix: { element: "card", colors: ["#3D7BFF", "#9BC0FF", "#FFFFFF"] },
  blitzrip: { element: "fire", colors: ["#FF8A2B", "#FFC15C", "#FFFFFF"] },
  prismote: { element: "holo", colors: ["#B45CFF", "#FF6FD8", "#FFFFFF"] },
  regalith: { element: "gold", colors: ["#FFD23D", "#FFF0A0", "#FFFFFF"] },
  rewindle: { element: "sound", colors: ["#F2B66B", "#FFE0B0", "#FFFFFF"] },
  boxtrot: { element: "earth", colors: ["#D9A66B", "#F0D2A8", "#FFFFFF"] },
  coinjure: { element: "gold", colors: ["#FFE03D", "#FFF4A0", "#FFFFFF"] },
  chronobble: { element: "electric", colors: ["#4CD8FF", "#B0F0FF", "#FFFFFF"] },
  dexplorer: { element: "grass", colors: ["#6BE03D", "#B8FF8A", "#FFFFFF"] },
  prospix: { element: "gold", colors: ["#FFC93D", "#FFF0A0", "#FFFFFF"] },
  majestro: { element: "gold", colors: ["#FF3D6E", "#FFC24D", "#FFF4C9"] },
  haggleby: { element: "wind", colors: ["#FF6BC8", "#3DE6E0", "#FFFFFF"] },
  beckonaut: { element: "sound", colors: ["#FF5A5A", "#FFB0A0", "#FFFFFF"] },
  pulsaroo: { element: "water", colors: ["#3DE6D0", "#A0FFF2", "#FFFFFF"] },
  voltara: { element: "electric", colors: ["#9A5CFF", "#4DE8FF", "#FFFFFF"] },
  supernoxx: { element: "mythic", colors: ["#FFB84D", "#FF6F9A", "#FFFFFF"] },
  // Wave 4: Levels 55 to 100 (Dec 30 2026)
  orbitick: { element: "mythic", colors: ["#7FA8FF", "#FFC27A", "#FFFFFF"] },
  vaultitan: { element: "steel", colors: ["#FF9D5C", "#FFD9B8", "#4DE8FF"] },
  abyssonar: { element: "water", colors: ["#1FD6C4", "#8CFFE9", "#FFE27A"] },
  astrolynx: { element: "night", colors: ["#8C7BFF", "#FFD98A", "#FFFFFF"] },
  meteorix: { element: "fire", colors: ["#FF5A2B", "#FFB03D", "#FFE9A8"] },
  tempestor: { element: "electric", colors: ["#5CC8FF", "#FFE45C", "#FFFFFF"] },
  solaraph: { element: "holo", colors: ["#FFB42E", "#FFE58A", "#FFFFFF"] },
  eclipsar: { element: "shadow", colors: ["#FF7A4D", "#FFC9A0", "#B98CFF"] },
  quasarix: { element: "psychic", colors: ["#C44DFF", "#4DF0FF", "#FFFFFF"] },
  cosmonarch: { element: "mythic", colors: ["#7DF3EA", "#FF8BD8", "#FFE38A"] },
};

const proUp = (tier: string | null | undefined) => tier === "pro" || tier === "ultimate";
export const isSleeveId = (id: unknown): id is string => typeof id === "string" && SLEEVE.has(id);
export const sleeveAllowed = (id: unknown, tier: string | null | undefined) =>
  isSleeveId(id) && proUp(tier) && (!SLEEVE.get(id)!.ultimate || tier === "ultimate");
export const isRevealChoice = (v: unknown): v is string => v === "off" || (typeof v === "string" && v in REVEAL_FX);

/** The character a member's icon belongs to (regular icon or Pass emote), if any. */
function iconCharacter(iconId: string | null | undefined) {
  if (!iconId) return null;
  const p = passIcon(iconId);
  const id = p ? p.character : iconId;
  return id in REVEAL_FX ? id : null;
}

type Saved = { sleeveId?: string | null; revealFx?: string | null; iconId?: string | null };

/** What the opening should show for this member right now. Everything falls away the moment perks end. */
export function openingStyle(saved: Saved | null | undefined, tier: string | null | undefined) {
  if (!proUp(tier)) return { sleeve: null, reveal: null };
  const sleeve = saved?.sleeveId && sleeveAllowed(saved.sleeveId, tier) ? sleeveUrl(saved.sleeveId) : null;
  const pick = saved?.revealFx === "off" ? null : saved?.revealFx && saved.revealFx in REVEAL_FX ? saved.revealFx : iconCharacter(saved?.iconId);
  return { sleeve, reveal: pick ? { character: pick, ...REVEAL_FX[pick] } : null };
}

/** "My Opening Style" picker data for the Rewards page. */
export function stylePicker(saved: Saved | null | undefined, tier: string | null | undefined, cap = levelCap()) {
  const auto = iconCharacter(saved?.iconId);
  return {
    unlocked: proUp(tier),
    sleeve: saved?.sleeveId && sleeveAllowed(saved.sleeveId, tier) ? saved.sleeveId : null,
    reveal: saved?.revealFx === "off" ? "off" : saved?.revealFx && saved.revealFx in REVEAL_FX ? saved.revealFx : null,
    autoReveal: auto,
    sleeves: PASS_SLEEVES.map((s) => ({ id: s.id, name: s.name, ultimate: s.ultimate, url: sleeveUrl(s.id), unlocked: sleeveAllowed(s.id, tier) })),
    characters: visibleIcons(cap).filter((i) => i.id in REVEAL_FX).map((i) => ({ id: i.id, name: i.name, element: REVEAL_FX[i.id].element, colors: REVEAL_FX[i.id].colors })),
  };
}
