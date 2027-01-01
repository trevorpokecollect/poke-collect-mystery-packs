// Pack lineup changes at a set time (Trevor, Dec 23 2026, "Approve, cut Wildcard"; Dec 24 2026, "For the collector pack
// and chase pack, make sure they're only back for 7 days"): when Saturday Dec 26 starts, the Collector and Chase Packs
// return for 7 days and the Wildcard Pack leaves. The Grail Pack's timer ends that same midnight; its cards feed Chase's
// list all week and it returns when Chase ends. Pure data and helpers; lineup.server.ts applies each step once.
// SITE_LINEUP=on (Railway) switches the steps and their dated wording on; anything else = nothing changes by itself.
// Leave it on after the steps have run: a pack that left keeps lending its cards to shared-pool packs because of it (blend.ts).
export type LineupPack = {
  active: boolean;
  priceBits?: number;
  /** On sale only until this time (the Limited countdown; the pack ends by itself). */
  until?: string;
  /** Off sale, but its pool keeps restocking (another pack's list draws from it): its own end timer is cleared. */
  keepFilling?: boolean;
  /** The pack sells only from its published list (store/pick-list.ts): no restock puts cards in a pool of its own. */
  listOnly?: boolean;
  /** Off sale and emptied (Trevor, Dec 26 2026: "If one goes off sale, it needs to be emptied and have any packs that
   *  used its pools switch to another pack"): when the step runs, every free card in its pool moves into this pack's
   *  pool, which takes its place for every list and shared-pool pack that drew from it, and no restock fills it again. */
  emptyTo?: string;
  /** Back on sale: hourly restocks fill its pool again (autoDrafts on). */
  refill?: boolean;
  /** Automatic restocks steer its pool to this EV (% of the price) from now on. */
  targetEvPct?: number;
};
/** `list`: the step counts only once SITE_LIST_PACKS has this pack on for everyone ("emerald:on"), so a new pack never goes
 *  on sale by the clock while it is still a staff preview. */
export type LineupStep = { id: string; at: string; packs: Record<string, LineupPack>; list?: string };

/** Central time is UTC-6 in winter. */
const BACK = "2026-12-26T06:00:00Z", OVER = "2027-01-02T06:00:00Z", GRAIL_EMPTY = "2026-12-26T15:15:00Z"; // 12 AM CT Sat Dec 26 to 12 AM CT Sat Jan 2: 7 days
export const LINEUP: LineupStep[] = [
  { id: "2026-12-26-collector-back", at: BACK, packs: { collector: { active: true, priceBits: 1500, until: OVER }, amethyst: { active: false } } },
  // Grail is switched off rather than left ended, so its pool keeps restocking: Chase's list draws from it all week.
  { id: "2026-12-26-chase-back", at: BACK, packs: { chase: { active: true, priceBits: 6000, until: OVER, listOnly: true }, grail: { active: false, keepFilling: true } } },
  // Dec 26 2026 9:15 AM CT: Grail's cards go to Chase, which sells from a list that already drew on them.
  { id: "2026-12-26-grail-to-chase", at: GRAIL_EMPTY, packs: { grail: { active: false, emptyTo: "chase" } } },
  // Chase's cards go back to Grail as it returns, so Grail is full from its first minute.
  { id: "2027-01-02-grail-back", at: OVER, packs: { collector: { active: false }, chase: { active: false, emptyTo: "grail" }, grail: { active: true, priceBits: 6500, refill: true } } },
  // Emerald (Trevor, Jan 1 2027: "We should probably create another pack to fill collector") takes Collector's price, its cards
  // and its restocks the minute Collector ends. A step of its own, so Grail's return never waits for it.
  { id: "2027-01-02-emerald", at: OVER, list: "emerald", packs: { collector: { active: false, emptyTo: "emerald" }, emerald: { active: true, priceBits: 1500, refill: true, targetEvPct: 97 } } },
];

/** The steps that count under these settings (see LineupStep.list). */
export const liveSteps = (env: NodeJS.ProcessEnv = process.env, steps = LINEUP) => {
  const on = (env.SITE_LIST_PACKS ?? "").toLowerCase().split(/[;,]/).map((x) => x.replace(/\s/g, ""));
  return steps.filter((s) => !s.list || on.includes(`${s.list}:on`));
};

export const lineupOn = (env: NodeJS.ProcessEnv = process.env) => (env.SITE_LINEUP ?? "").trim().toLowerCase() === "on";

/** Packs a later step puts back on sale (`withinMs`: only the ones back that soon): the morning Fresh Shuffle keeps
 *  trading their cards while they are away. */
export const returningPacks = (now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP, withinMs = Infinity) =>
  new Set(!lineupOn(env) ? [] : liveSteps(env, steps).filter((s) => Date.parse(s.at) > now.getTime() && Date.parse(s.at) - now.getTime() <= withinMs).flatMap((s) => Object.entries(s.packs).filter(([, p]) => p.active).map(([id]) => id)));

/** Has a step taken this pack off sale (and no later one put it back)? */
export function leftLineup(packId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) {
  if (!lineupOn(env)) return false;
  const past = liveSteps(env, steps).filter((s) => Date.parse(s.at) <= now.getTime() && s.packs[packId]).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return past.length > 0 && !past[past.length - 1].packs[packId].active;
}

/** Has a step put this pack back on sale by now? */
export function joinedLineup(packId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) {
  return lineupOn(env) && !leftLineup(packId, now, env, steps) && liveSteps(env, steps).some((s) => Date.parse(s.at) <= now.getTime() && s.packs[packId]?.active);
}
/** Changes whenever a step passes: for cached copy that names packs. */
export const lineupStage = (now = new Date(), env: NodeJS.ProcessEnv = process.env, steps = LINEUP) => (lineupOn(env) ? liveSteps(env, steps).filter((s) => Date.parse(s.at) <= now.getTime()).length : -1);
