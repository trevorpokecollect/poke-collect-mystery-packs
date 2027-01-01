// Pool write guard (Trevor, Dec 16 2026: "we're letting way too many bugs cost us money").
//
// Every path that changes a pack pool saves a pool version through recordVersion (restock.server.ts): staff Stage →
// Publish and Move To Pool, Auto-Pick's publish, Auto Restock, the hourly EV fix, Mythic refill, prize borrowing, staff and
// automatic Reshuffle, Pool Reset, Fresh Shuffle, Priority Swaps, Spotlight / Box Hunt, Grail Escape, Slab Invasion and the
// staff "change or delete a pooled card" fix. Before Dec 16 each of them checked the pool's value its own way (some with a
// stale draw factor, staff publish not at all), which is how a stripped Booster Mystery Box ran at 1,282% EV and a ~50,000
// Cardbit sealed pack went into the box by hand. recordVersion now hands the pool before and after the change to this one
// check, inside the same transaction, so a refused change is rolled back as if it never happened.
//
// A change is refused when it makes things worse in one of these ways (a change that moves a bad pool back toward its
// range is always allowed, so fixes are never blocked):
//   1. EV: the exact EV after (different printings per pack, Japanese cap, Box Hunt items counted) is above the top of
//      the pack's band + SITE_POOL_GUARD_SLACK points (default 0.5), and higher than before.
//   2. Loop: EV × (Sell Back share + the 3% Pack Pass Ultimate bonus) reaches 100%, and is higher than before: buying
//      packs and selling every card back would return more Cardbits than were spent.
//   3. Mythic (Trevor, Dec 16 2026): a change that adds a Mythic to a pack with a Mythic tier, when afterwards the pack
//      would hold more Mythics than its rule allows, or its Mythics would hold more than its share of the pack's value
//      (Mythic retail ÷ (packs left × pack price)). Premium packs (Gold, Grail, Collector, Booster Mystery Box): 1 per 200
//      packs left (at least 1), at most 5% of the value. Every other pack (Bit, Wildcard...): 1 Mythic, at most 3%.
//      Only adds are blocked: Mythics already in a pool stay until pulled. Copies a spotlight / Box Hunt event added on
//      purpose are not counted. SITE_MYTHIC_RULES (JSON per pack id) changes a pack's rule; see mythicRuleFor.
//      One Mythic is always allowed when it is worth at most MYTHIC_FLOOR_ROOM (1.5) x the pack's Mythic floor (Trevor,
//      Dec 17 2026: "mythic cards missing in pools that have room for them"): in Wildcard, Pixel and Sapphire 3% of the
//      value was below the Mythic floor itself, so no card could ever qualify.
// Spotlight / Box Hunt starts and ends (meta.event) get SITE_POOL_GUARD_EVENT_SLACK (default 5) instead of the 0.5 slack:
// those events lift a pack on purpose. The loop rule still applies to them in full.
// A staff publish may override with a typed reason; the override is logged and alerted. SITE_POOL_GUARD=alert logs and
// alerts without refusing; SITE_POOL_GUARD=off turns the guard off (emergency only).

export type GuardMode = "on" | "alert" | "off";
export type GuardState = {
  ev: number | null;
  mythics: number;
  /** Mythic retail as % of packs left × price. */
  mythicPct?: number;
  packsLeft?: number;
  /** The share one Mythic worth MYTHIC_FLOOR_ROOM × the pack's Mythic floor would take (always allowed for a single Mythic). */
  mythicFloorPct?: number;
};
/** A pack's single Mythic may always be worth up to this many times its Mythic floor (topTierMin), whatever its share. */
export const MYTHIC_FLOOR_ROOM = 1.5;
/** perPacks: one Mythic per this many packs left (null = fixed `cap`); sharePct: most of the pack's value in Mythics. */
export type MythicRule = { perPacks: number | null; cap: number; sharePct: number | null };
export type GuardInput = {
  /** The pack's name (SitePack.title): these messages go to staff, in the alert email and Card Broker's Pools. */
  packName: string;
  band: { lo: number; hi: number } | null;
  /** Sell Back share the loop check uses, Ultimate bonus included (0.93). */
  loopShare: number;
  before: GuardState;
  after: GuardState;
  /** The pack's Mythic rule, or null when the pack has no Mythic tier (or the change is an event's). */
  mythicRule: MythicRule | null;
  slack: number;
};
export type GuardViolation = { rule: "ev" | "loop" | "mythic"; message: string };

export function guardMode(env: NodeJS.ProcessEnv = process.env): GuardMode {
  const raw = (env.SITE_POOL_GUARD ?? "").trim().toLowerCase();
  return raw === "off" ? "off" : raw === "alert" ? "alert" : "on";
}
export function guardSlack(env: NodeJS.ProcessEnv = process.env) {
  const n = Number(env.SITE_POOL_GUARD_SLACK);
  return Number.isFinite(n) && n >= 0 && n <= 20 ? n : 0.5;
}
/** Spotlight / Box Hunt starts and ends lift a pack on purpose (a chase card for the night, offset by holds): they may
 *  go SITE_POOL_GUARD_EVENT_SLACK points (default 5, the same as Grail Escape's lift and the hard stop) over the band. */
export function guardEventSlack(env: NodeJS.ProcessEnv = process.env) {
  const n = Number(env.SITE_POOL_GUARD_EVENT_SLACK);
  return Number.isFinite(n) && n >= 0 && n <= 20 ? n : 5;
}
/** Premium packs: 1 Mythic per 200 packs left, Mythics at most 5% of the value. Others: 1 Mythic, at most 3%. */
export const PREMIUM_MYTHIC_PACKS = ["gold", "grail", "collector", "emerald", "booster-box"];
const PREMIUM_RULE: MythicRule = { perPacks: 200, cap: 1, sharePct: 5 };
const CHEAP_RULE: MythicRule = { perPacks: null, cap: 1, sharePct: 3 };
/**
 * A pack's Mythic rule. SITE_MYTHIC_RULES = JSON {"bit":{"perPacks":null,"cap":1,"sharePct":3},"default":{...}} overrides
 * any field per pack ("default" for packs not named); sharePct null = no value limit.
 */
export function mythicRuleFor(packId: string, env: NodeJS.ProcessEnv = process.env): MythicRule {
  let map: Record<string, Partial<MythicRule>> = {};
  const raw = (env.SITE_MYTHIC_RULES ?? "").trim();
  if (raw) {
    try {
      const j = JSON.parse(raw);
      if (j && typeof j === "object") map = j;
    } catch {
      map = {};
    }
  }
  const base = PREMIUM_MYTHIC_PACKS.includes(packId) ? PREMIUM_RULE : CHEAP_RULE;
  const o = { ...(map.default ?? {}), ...(map[packId] ?? {}) };
  const num = (v: unknown, min: number) => (typeof v === "number" && Number.isFinite(v) && v >= min ? v : undefined);
  return {
    perPacks: o.perPacks === null ? null : num(o.perPacks, 1) != null ? Math.floor(o.perPacks as number) : base.perPacks,
    cap: num(o.cap, 0) != null ? Math.floor(o.cap as number) : base.cap,
    sharePct: o.sharePct === null ? null : num(o.sharePct, 0) ?? base.sharePct,
  };
}
/** Most Mythics the rule allows with this many packs left. */
export function mythicCapFor(rule: MythicRule, packsLeft: number) {
  return rule.perPacks ? Math.max(rule.cap, Math.floor(Math.max(0, packsLeft) / rule.perPacks)) : rule.cap;
}

const pct = (n: number) => `${Math.round(n * 100) / 100}%`;

/** The rules above, pure. Returns every rule the change breaks (empty = allowed). */
export function evaluatePoolWrite(g: GuardInput): GuardViolation[] {
  const out: GuardViolation[] = [];
  const { ev: b, mythics: mb } = g.before;
  const { ev: a, mythics: ma } = g.after;
  const rose = a != null && (b == null || a > b + 0.01);
  if (g.band && a != null && rose && a > g.band.hi + g.slack)
    out.push({ rule: "ev", message: `would take ${g.packName} to ${pct(a)} EV (was ${b == null ? "empty" : pct(b)}; range tops out at ${pct(g.band.hi)})` });
  if (a != null && rose && a * g.loopShare >= 100)
    out.push({ rule: "loop", message: `would let ${g.packName} pay back more than it costs (EV ${pct(a)} × Sell Back ${Math.round(g.loopShare * 100)}% ≥ 100%)` });
  if (g.mythicRule && ma > mb) {
    const cap = mythicCapFor(g.mythicRule, g.after.packsLeft ?? 0);
    const share = g.after.mythicPct ?? 0;
    if (ma > cap) out.push({ rule: "mythic", message: `would put ${ma} Mythics in ${g.packName} (limit ${cap}${g.mythicRule.perPacks ? `: 1 per ${g.mythicRule.perPacks} packs left` : ""})` });
    else if (g.mythicRule.sharePct != null) {
      const limit = ma <= 1 ? Math.max(g.mythicRule.sharePct, g.after.mythicFloorPct ?? 0) : g.mythicRule.sharePct;
      if (share > limit + 1e-9) out.push({ rule: "mythic", message: `would put ${pct(share)} of ${g.packName}'s value in Mythics (limit ${pct(limit)})` });
    }
  }
  return out;
}

export const guardMessage = (violations: GuardViolation[]) =>
  `Blocked by the pool safety check: this change ${violations.map((v) => v.message).join("; ")}. Nothing was changed.`;
