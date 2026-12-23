// Pack lineup changes at a set time (Trevor, Dec 23 2026, "Approve, cut Wildcard": the Collector Pack returns and the
// Wildcard Pack leaves when Saturday Dec 26 starts, and the Grail Pack, whose timer ends that same midnight, returns
// Monday Dec 28 with new cards). Pure data and helpers; lineup.server.ts applies each step once.
// SITE_LINEUP=on (Railway) switches the steps and their dated wording on; anything else = nothing changes by itself.
// Leave it on after the steps have run: a pack that left keeps lending its cards to shared-pool packs because of it (blend.ts).
export type LineupPack = { active: boolean; priceBits?: number };
export type LineupStep = { id: string; at: string; packs: Record<string, LineupPack> };

/** Central time is UTC-6 in December. */
export const LINEUP: LineupStep[] = [
  { id: "2026-12-26-collector-back", at: "2026-12-26T06:00:00Z", packs: { collector: { active: true, priceBits: 1500 }, amethyst: { active: false } } },
  { id: "2026-12-28-grail-back", at: "2026-12-28T22:00:00Z", packs: { grail: { active: true, priceBits: 6500 } } }, // 4 PM CT
];

export const lineupOn = (env: NodeJS.ProcessEnv = process.env) => (env.SITE_LINEUP ?? "").trim().toLowerCase() === "on";

/** Packs a later step puts back on sale: the morning Fresh Shuffle keeps trading their cards while they are away. */
export const returningPacks = (now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) =>
  new Set(!lineupOn(env) ? [] : steps.filter((s) => Date.parse(s.at) > now.getTime()).flatMap((s) => Object.entries(s.packs).filter(([, p]) => p.active).map(([id]) => id)));

/** Has a step taken this pack off sale (and no later one put it back)? */
export function leftLineup(packId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) {
  if (!lineupOn(env)) return false;
  const past = steps.filter((s) => Date.parse(s.at) <= now.getTime() && s.packs[packId]).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return past.length > 0 && !past[past.length - 1].packs[packId].active;
}

/** Has a step put this pack back on sale by now? */
export function joinedLineup(packId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) {
  return lineupOn(env) && !leftLineup(packId, now, env, steps) && steps.some((s) => Date.parse(s.at) <= now.getTime() && s.packs[packId]?.active);
}
/** Changes whenever a step passes: for cached copy that names packs. */
export const lineupStage = (now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) => (lineupOn(env) ? steps.filter((s) => Date.parse(s.at) <= now.getTime()).length : -1);
