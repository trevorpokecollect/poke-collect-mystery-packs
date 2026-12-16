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
//   3. Mythic: a pack with a Mythic tier would hold more Mythic-value copies than SITE_MYTHIC_CAPS allows (default 1,
//      the same one-at-a-time rule the Mythic refill follows), counting only copies a spotlight / Box Hunt event did not
//      add on purpose.
// Spotlight / Box Hunt starts and ends (meta.event) get SITE_POOL_GUARD_EVENT_SLACK (default 5) instead of the 0.5 slack:
// those events lift a pack on purpose. The loop rule still applies to them in full.
// A staff publish may override with a typed reason; the override is logged and alerted. SITE_POOL_GUARD=alert logs and
// alerts without refusing; SITE_POOL_GUARD=off turns the guard off (emergency only).

export type GuardMode = "on" | "alert" | "off";
export type GuardState = { ev: number | null; mythics: number };
export type GuardInput = {
  packId: string;
  band: { lo: number; hi: number } | null;
  /** Sell Back share the loop check uses, Ultimate bonus included (0.93). */
  loopShare: number;
  before: GuardState;
  after: GuardState;
  /** Most Mythic-value copies allowed, or null when the pack has no Mythic tier. */
  mythicCap: number | null;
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
/** Packs per Mythic (Trevor, Dec 16 2026: "1 mythic per 200 packs"): SITE_MYTHIC_PER_PACKS, default 200. */
export function mythicPerPacks(env: NodeJS.ProcessEnv = process.env) {
  const n = Number(env.SITE_MYTHIC_PER_PACKS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 200;
}
/**
 * Mythic cap per pack: one Mythic per 200 packs left (at least 1), so a pack never offers better than a 1-in-200 Mythic
 * from a restock. SITE_MYTHIC_CAPS = JSON {"gold":2} or "default=1,gold=2" pins a fixed cap instead.
 */
export function mythicCapFor(packId: string, packsLeft = 0, env: NodeJS.ProcessEnv = process.env) {
  const raw = (env.SITE_MYTHIC_CAPS ?? "").trim();
  let map: Record<string, number> = {};
  if (raw.startsWith("{")) {
    try {
      map = JSON.parse(raw);
    } catch {
      map = {};
    }
  } else if (raw) {
    for (const part of raw.split(",")) {
      const [k, v] = part.split("=").map((x) => x.trim());
      if (k && v != null) map[k] = Number(v);
    }
  }
  const pick = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
  return pick(map[packId]) ?? pick(map.default) ?? Math.max(1, Math.floor(Math.max(0, packsLeft) / mythicPerPacks(env)));
}

const pct = (n: number) => `${Math.round(n * 100) / 100}%`;

/** The rules above, pure. Returns every rule the change breaks (empty = allowed). */
export function evaluatePoolWrite(g: GuardInput): GuardViolation[] {
  const out: GuardViolation[] = [];
  const { ev: b, mythics: mb } = g.before;
  const { ev: a, mythics: ma } = g.after;
  const rose = a != null && (b == null || a > b + 0.01);
  if (g.band && a != null && rose && a > g.band.hi + g.slack)
    out.push({ rule: "ev", message: `would take ${g.packId} to ${pct(a)} EV (was ${b == null ? "empty" : pct(b)}; range tops out at ${pct(g.band.hi)})` });
  if (a != null && rose && a * g.loopShare >= 100)
    out.push({ rule: "loop", message: `would let ${g.packId} pay back more than it costs (EV ${pct(a)} × Sell Back ${Math.round(g.loopShare * 100)}% ≥ 100%)` });
  if (g.mythicCap != null && ma > mb && ma > g.mythicCap)
    out.push({ rule: "mythic", message: `would put ${ma} Mythics in ${g.packId} (limit ${g.mythicCap})` });
  return out;
}

export const guardMessage = (violations: GuardViolation[]) =>
  `Blocked by the pool safety check: this change ${violations.map((v) => v.message).join("; ")}. Nothing was changed.`;
