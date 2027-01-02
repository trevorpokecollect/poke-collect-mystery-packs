import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LIST_CHASE_LOCK, SPOTLIGHT_LOCK, spotlightLock } from "../core/restock.server";
import { siteFacts } from "../help/facts.server";
import { autoListSize, drawsFromList, isListPack, LADDER, LIST_RULES, listEvPct, listLanguage, listMode, listPackIds, listRule, pickList, TIER_GAP_MAX, tierGapPct, withListCopy, type ListCard } from "./pick-list";

const rule = LIST_RULES.collector;
// A repeatable shuffle, so a failing pick can be read again.
const seeded = (s = 7) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
/** `n` different cards per value band, a third of them Japanese. */
function stock(n: number, others = 1): ListCard[] {
  const bands: [number, number][] = [[600, 1075], [1075, 1500], [1500, 2325], [2325, 4000], [4000, 15000], [15000, 20000]];
  const r = seeded(11);
  // Mythic-size cards sit in Collector's own pool only (its Mythic is never shared, Dec 27 2026).
  return bands.flatMap(([lo, hi], b) => Array.from({ length: b < 2 ? n * 3 : n }, (_, i) => { const v = Math.round(lo + (hi - 1 - lo) * r()); return { id: `c${b}-${i}`, key: `k${b}-${i}`, v, jp: i % 3 === 0, others: v >= 10_000 && others === 1 ? 0 : others }; }));
}
const input = (cards: ListCard[], over = {}) => ({ rule, priceBits: 1500, cards, current: [] as string[], seen: new Map<string, number>(), yesterday: null, now: 1e12, rand: seeded(), ...over });

describe("list pack rules", () => {
  it("is off, staff only or on from SITE_LIST_PACKS", () => {
    expect(listMode("collector", {})).toBe("off");
    expect(listMode("collector", { SITE_LIST_PACKS: "collector:staff" })).toBe("staff");
    expect(listMode("prism", { SITE_LIST_PACKS: "prism:on" })).toBe("off"); // no rules written for it
    expect(listMode("collector", { SITE_LIST_PACKS: "collector" })).toBe("off"); // a mode is always spelled out
    expect(drawsFromList("collector", false, { SITE_LIST_PACKS: "collector:staff" })).toBe(false);
    expect(drawsFromList("collector", true, { SITE_LIST_PACKS: "collector:staff" })).toBe(true);
    expect(drawsFromList("collector", false, { SITE_LIST_PACKS: "collector:on" })).toBe(true);
    // Switched on early, it stays staff only until the pack's own return (Sat Dec 26 2026, 12 AM CT).
    const env = { SITE_LIST_PACKS: "collector:on", SITE_LINEUP: "on" };
    expect(listMode("collector", env, new Date("2026-12-26T05:59:59Z"))).toBe("staff");
    expect(listMode("collector", env, new Date("2026-12-26T06:00:00Z"))).toBe("on");
    expect(listPackIds({ SITE_LIST_PACKS: "collector:staff" })).toEqual(["collector"]);
  });

  it("How It Works, Policies and Ask Latch mention card lists only once a list is on for everyone", () => {
    for (const f of ["how-it-works.html", "policies.html"]) {
      const html = readFileSync(`app/site/partials/${f}`, "utf8");
      expect(withListCopy(html, false)).not.toMatch(/published list of cards/);
      expect(withListCopy(html, true)).toMatch(/published list of cards/);
      expect(withListCopy(html, true)).not.toContain("<!--list:");
    }
    vi.stubEnv("SITE_LIST_PACKS", "collector:staff");
    expect(siteFacts(false)).not.toMatch(/published list of up to/);
    vi.stubEnv("SITE_LIST_PACKS", "collector:on");
    expect(siteFacts(false)).toMatch(/published list of up to 400 cards/);
    vi.unstubAllEnvs();
  });

  it("picks a full list inside every rule", () => {
    const cards = stock(120);
    const r = pickList(input(cards));
    const by = new Map(cards.map((c) => [c.id, c]));
    const on = r.ids.map((id) => by.get(id)!);
    expect(on).toHaveLength(rule.size);
    expect(new Set(on.map((c) => c.key)).size).toBe(rule.size); // every card different
    expect(on.every((c) => c.v >= rule.minBits && c.v <= rule.maxBits)).toBe(true);
    expect(on.filter((c) => c.jp).length).toBeLessThanOrEqual(rule.size * 0.4);
    expect(listEvPct(on, 1500)!).toBeCloseTo(rule.aimPct, 0);
    for (const t of rule.tiers) expect(Math.abs((r.tiers[t.name] ?? 0) - (rule.size * t.pct) / 100)).toBeLessThanOrEqual(3);
    expect(r.tiers.Mythic).toBe(1);
  });

  it("follows the tier ladder: Common about 40%, Rare starts at the pack price, Mythic at 10x", () => {
    const t = Object.fromEntries(rule.tiers.map((x) => [x.name, x]));
    expect(rule.tiers.reduce((a, x) => a + x.pct, 0)).toBeCloseTo(100, 6);
    expect(t.Common.pct).toBe(38.92);
    expect([t.Rare.min, t.Mythic.min]).toEqual([1500, 10_000]); // Mythic from 10,000 (Trevor, Dec 26 2026)
    expect([t.Epic.min, t.Legendary.min]).toEqual([2325, 4000]); // Trevor, Dec 11 2026
    expect(t.Legendary.pct).toBe(3);
    expect(rule.singleMaxBits).toBe(15_000);
  });

  it("Collector: a single Mythic is 10,000-15,000, about 12 Legendaries; a Slab Invasion slab may still go higher", () => {
    const cards = [...stock(120), { id: "big", key: "big", v: 31_975, jp: false, others: 1 }];
    const r = pickList(input(cards));
    expect(r.ids).not.toContain("big");
    const on = r.ids.map((id) => cards.find((c) => c.id === id)!);
    expect(Math.max(...on.map((c) => c.v))).toBeLessThanOrEqual(15_000);
    expect(r.tiers.Mythic).toBe(1);
    expect(r.tiers.Legendary).toBe(12);
    const slab = pickList(input([...stock(120), { id: "slab", key: "slab", v: 31_975, jp: false, others: 0, slab: true }]));
    expect(slab.ids).toContain("slab");
  });

  it("Collector's Mythic slab is never one another pack on sale can draw (Dec 27 2026: Lugia, on Chase's list too)", () => {
    const slab = (id: string, v: number, others: number): ListCard => ({ id, key: id, v, jp: false, others, slab: true });
    const r = pickList(input([...stock(120), slab("shared", 25_000, 1), slab("small", 8200, 1)]));
    expect(r.ids).not.toContain("shared");
    expect(r.ids).toContain("small"); // under the Mythic floor a shared slab is still fine
    expect(r.tiers.Mythic).toBe(1); // its own single keeps the spot
    expect(pickList(input([...stock(120), slab("shared", 25_000, 1), slab("own", 16_868, 0)])).ids).toContain("own");
  });

  it("Slab Invasion: a slab we named in a post gets its place before bigger ones", () => {
    const slab = (i: number, v: number, first?: boolean): ListCard => ({ id: `s${i}`, key: `s${i}`, v, jp: false, others: 1, slab: true, ...(first ? { first } : {}) });
    const bigger = Array.from({ length: 20 }, (_, i) => slab(i + 1, 9000 + i * 40)); // more than the 12 Legendary places
    const pick = (first: boolean) => pickList(input([...stock(60), ...bigger, slab(0, 5000, first)]));
    expect(pick(false).ids).not.toContain("s0");
    const r = pick(true);
    expect(r.ids).toContain("s0");
    expect(r.tiers.Legendary).toBeLessThanOrEqual(12);
    expect(r.evPct!).toBeCloseTo(rule.aimPct, 0);
  });

  it("Slab Invasion: the next check leaves the list alone, even when a big slab Mythic moved cards between tiers", () => {
    const slab = (i: number, v: number): ListCard => ({ id: `s${i}`, key: `s${i}`, v, jp: false, others: v >= 10_000 ? 0 : 1, slab: true });
    const slabs = [slab(0, 36_200), ...Array.from({ length: 60 }, (_, i) => slab(i + 1, 1000 + i * 60))];
    const cards = [...stock(60), ...slabs]; // few enough singles that values alone can't hold it
    const first = pickList(input(cards));
    expect(first.tiers.Common).toBeGreaterThan(Math.round(rule.size * 0.3892)); // over its share, to hold the value
    const again = pickList(input(cards, { current: first.ids, driftPct: 1, rand: seeded(3) }));
    expect([again.added, again.removed]).toEqual([[], []]);
    const more = pickList(input([...cards, slab(99, 1200)], { current: first.ids, driftPct: 1, rand: seeded(3) }));
    expect(more.added).toEqual(["s99"]);
    expect(more.removed).toHaveLength(1);
  });

  it("Chase: 250 different cards from 2,400 Cardbits, Rare from its 6,000 price, one Mythic", () => {
    const chase = LIST_RULES.chase;
    expect(chase.tiers.reduce((a, x) => a + x.pct, 0)).toBeCloseTo(100, 6);
    expect(Object.fromEntries(chase.tiers.map((x) => [x.name, x.min]))).toEqual({ Common: 0, Uncommon: 3825, Rare: 6000, Epic: 10_200, Legendary: 20_000, Mythic: 40_000 });
    const values = [...Array.from({ length: 200 }, (_, i) => 2000 + i * 9), ...Array.from({ length: 120 }, (_, i) => 3825 + i * 18), ...Array.from({ length: 80 }, (_, i) => 6000 + i * 50), ...Array.from({ length: 30 }, (_, i) => 10_200 + i * 300), ...Array.from({ length: 10 }, (_, i) => 20_500 + i * 400), 57_500, 61_000];
    const cards = values.map((v, i) => ({ id: `c${i}`, key: `k${i}`, v, jp: i % 3 === 0, others: 1 }));
    const r = pickList({ rule: chase, priceBits: 6000, cards, current: [], seen: new Map(), yesterday: null, now: 0 });
    const on = r.ids.map((id) => cards.find((c) => c.id === id)!);
    expect(new Set(on.map((c) => c.key)).size).toBe(250);
    expect(Math.min(...on.map((c) => c.v))).toBeGreaterThanOrEqual(2400);
    expect([57_500, 61_000]).toContain(Math.max(...on.map((c) => c.v)));
    expect(r.evPct!).toBeGreaterThan(95);
    expect(r.evPct!).toBeLessThan(98.89);
    expect(r.tiers.Mythic).toBe(1);
  });

  it("Chase's list follows the stock: every eligible card but 10%, from 150 up to 600, and holds still for small moves", () => {
    const chase = LIST_RULES.chase;
    // n cards at the tier shares, a few over in each tier above Common: Common is what limits the list.
    const mk = (n: number, extra: Partial<ListCard> = {}) => { const at = (i: number) => { let x = ((i * 0.618034) % 1) * 100; for (const t of chase.tiers) { if (x < t.pct) return Math.max(2400, t.min); x -= t.pct; } return 2400; }; return Array.from({ length: n }, (_, i) => ({ id: `a${i}`, key: `a${i}`, v: at(i), jp: false, others: 1, ...extra })); };
    const near = (n: number, want: number) => { expect(n).toBeGreaterThan(want * 0.85); expect(n).toBeLessThanOrEqual(want); };
    const at350 = autoListSize(chase, mk(350));
    near(at350, 315);
    expect(autoListSize(chase, mk(100))).toBe(150); // never under 150
    expect(autoListSize(chase, mk(900))).toBe(600); // nor over 600
    expect(autoListSize(chase, mk(350), at350 + 4)).toBe(at350 + 4); // under 5 away: keeps the size it had
    expect(autoListSize(chase, mk(350), at350 + 5)).toBe(at350);
    // Copies of one card count once; cards it can't take (too cheap, in 3 packs, slabs) don't count.
    const twice = [...mk(350), ...mk(350).map((c) => ({ ...c, id: `b${c.id}` }))];
    expect(autoListSize(chase, twice)).toBe(at350);
    expect(autoListSize(chase, [...mk(350), ...mk(50, { v: 1000 }).map((c) => ({ ...c, key: `x${c.key}` })), ...mk(50, { others: 3 }).map((c) => ({ ...c, key: `y${c.key}` })), ...mk(50, { slab: true }).map((c) => ({ ...c, key: `z${c.key}` }))])).toBe(at350);
    expect(autoListSize(LIST_RULES.collector, mk(900))).toBe(400); // Collector keeps its set size
  });

  it("never lists a second Mythic when the list grows past 375 cards", () => {
    const chase = { ...LIST_RULES.chase, size: 500 };
    const vals = [...Array.from({ length: 220 }, (_, i) => 2400 + i * 2), ...Array.from({ length: 160 }, (_, i) => 3825 + i * 13), ...Array.from({ length: 110 }, (_, i) => 6000 + i * 38), ...Array.from({ length: 30 }, (_, i) => 10_200 + i * 300), ...Array.from({ length: 20 }, (_, i) => 20_000 + i * 50), 50_000, 50_100, 50_200];
    const cards = vals.map((v, i) => ({ id: `m${i}`, key: `m${i}`, v, jp: false, others: 1 }));
    const r = pickList({ rule: chase, priceBits: 6000, cards, current: [], seen: new Map(), yesterday: null, now: 0 });
    expect(r.tiers.Mythic).toBe(1);
  });

  // Dec 30 2026: two Legendaries came back to Chase, every cheaper card was already on its list, and the value steering
  // traded its Espeon (54,600), the only Mythic, for a Legendary. The list stayed full, so no Mythic came back either.
  const nearly = (common: number) => {
    const vals = [...Array.from({ length: 81 }, () => common), ...Array.from({ length: 61 }, () => 5200), ...Array.from({ length: 40 }, () => 7000), ...Array.from({ length: 11 }, () => 11_000), ...Array.from({ length: 6 }, (_, i) => 20_000 + i * 20), 54_600];
    return vals.map((v, i): ListCard => ({ id: `n${i}`, key: `n${i}`, v, jp: false, others: 1 }));
  };
  const keep = (cards: ListCard[], current: ListCard[]) =>
    pickList({ rule: { ...LIST_RULES.chase, size: 200 }, priceBits: 6000, cards, current: current.map((c) => c.id), seen: new Map(), yesterday: null, now: 0, rand: seeded() });
  const spare: ListCard = { id: "spare", key: "spare", v: 20_400, jp: false, others: 1 };

  it("the value steering never trades away the last Mythic while the value is in its range", () => {
    const on = nearly(3600);
    const ev = listEvPct(on, 6000)!;
    expect(ev).toBeGreaterThan(97.5);
    expect(ev).toBeLessThan(98.89);
    const r = keep([...on, spare], on);
    expect(r.tiers.Mythic).toBe(1);
    expect(r.ids).toContain("n199");
  });

  it("still gives the last Mythic up when nothing else brings the value back into its range", () => {
    const on = nearly(3800);
    expect(listEvPct(on, 6000)!).toBeGreaterThan(98.89);
    expect(keep([...on, spare], on).ids).not.toContain("n199");
  });

  // Chase on Dec 30 2026: 12% Epics (set to 5.33%) and one Legendary (3.33%), with nine more Legendaries in its own pool.
  it("a worn list goes back to its tier shares with few changes, and then stays put", () => {
    const chase = { ...LIST_RULES.chase, size: 200 };
    const band = (id: string, n: number, lo: number, hi: number): ListCard[] => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, key: `${id}${i}`, v: Math.round(lo + ((hi - lo) * i) / n), jp: false, others: 1 }));
    const C = band("c", 95, 2450, 3820), U = band("u", 70, 3830, 5900), R = band("r", 48, 6000, 10_100), E = band("e", 30, 10_200, 19_000), L = band("l", 9, 20_100, 30_000);
    const mythic: ListCard = { id: "m", key: "m", v: 50_000, jp: false, others: 0 };
    const cards = [...C, ...U, ...R, ...E, ...L, mythic];
    const worn = [...C.slice(0, 75), ...U.slice(0, 58), ...R.slice(0, 41), ...E.slice(0, 24), L[0], mythic].map((c) => c.id);
    const go = (current: string[], rebalance?: boolean) => pickList({ rule: chase, priceBits: 6000, cards, current, seen: new Map(), yesterday: null, now: 0, rand: seeded(), rebalance });
    expect(worn).toHaveLength(200);
    const before = go(worn), after = go(worn, true);
    expect(tierGapPct(chase, before)).toBeGreaterThan(TIER_GAP_MAX);
    expect(tierGapPct(chase, after)).toBeLessThan(TIER_GAP_MAX); // cheaper cards now hold the value, so it lands a little further off than before Jan 1 2027
    expect(after.tiers.Legendary).toBeGreaterThanOrEqual(6);
    expect(after.tiers.Mythic).toBe(1);
    expect(after.ids).toHaveLength(200);
    expect(after.evPct!).toBeGreaterThan(chase.loPct);
    expect(after.evPct!).toBeLessThan(chase.hiPct);
    expect(after.added.length).toBeLessThan(40);
    expect(go(after.ids)).toMatchObject({ added: [], removed: [] });
  });

  it("leaves a tier the stock can't fill as it is", () => {
    const chase = { ...LIST_RULES.chase, size: 200 };
    const cards: ListCard[] = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, key: `n${i}`, v: i < 100 ? 3000 : i < 170 ? 5000 : 12_000, jp: false, others: 1 }));
    const all = cards.map((c) => c.id);
    expect(pickList({ rule: chase, priceBits: 6000, cards, current: all, seen: new Map(), yesterday: null, now: 0, rand: seeded(), rebalance: true }).ids).toHaveLength(200);
  });

  it("a full list without a Mythic makes room for one that is in stock", () => {
    const on = nearly(3800), mythic = on.pop()!;
    const current = [...on, { ...spare, v: 11_000 }];
    const cheap = Array.from({ length: 60 }, (_, i): ListCard => ({ id: `p${i}`, key: `p${i}`, v: 2400 + i, jp: false, others: 1 }));
    const r = keep([...current, ...cheap, mythic], current);
    expect(r.ids).toHaveLength(200);
    expect(r.tiers.Mythic).toBe(1);
    expect(r.evPct!).toBeGreaterThan(95);
    expect(r.evPct!).toBeLessThan(98.89);
    // With none in stock nothing leaves the list.
    expect(keep([...current, ...cheap], current).tiers.Mythic).toBeUndefined();
  });

  it("Collector's Mythic is a single no other pack on sale can draw", () => {
    const base = stock(120).filter((c) => c.v < 10_000);
    const shared = { id: "shared", key: "shared", v: 12_000, jp: false, others: 1 };
    const own = { id: "own", key: "own", v: 11_000, jp: false, others: 0 };
    expect(pickList(input([...base, shared])).tiers.Mythic ?? 0).toBe(0);
    const r = pickList(input([...base, shared, own]));
    expect(r.ids).toContain("own");
    expect(r.ids).not.toContain("shared");
    // Below the Mythic floor a card in one other pack is still fine.
    expect(pickList(input([...base.map((c) => ({ ...c, others: 1 })), own])).ids).toContain("own");
  });

  it("never lists a second Mythic, even when every other tier runs short", () => {
    const cards = stock(120).filter((c) => c.v >= 10_000 || c.v < 900);
    expect(pickList(input(cards)).tiers.Mythic).toBe(1);
  });

  it("picks the whole list again when the rules change", () => {
    const cards = stock(120);
    const by = new Map(cards.map((c) => [c.id, c]));
    const old = cards.filter((c) => c.v < 1500).slice(0, rule.size).map((c) => c.id); // a list from other rules: no hits at all
    const seen = new Map(old.map((id) => [by.get(id)!.key, 1e12]));
    expect(pickList(input(cards, { current: old, seen })).tiers.Rare ?? 0).toBeLessThan(50); // a normal top-up keeps what is there
    const r = pickList(input(cards, { current: old, seen, repick: true }));
    for (const t of rule.tiers) expect(Math.abs((r.tiers[t.name] ?? 0) - (rule.size * t.pct) / 100)).toBeLessThanOrEqual(3);
    expect(r.removed.length).toBeGreaterThan(0);
  });

  it("Collector keeps its tiers when Crown's list holds most of the mid-value cards too (Dec 29 2026: 53% Commons)", () => {
    const cards = stock(120).map((c) => (c.v >= 900 && c.v < 10_000 ? { ...c, others: 2 } : c));
    const r = pickList(input(cards));
    for (const t of rule.tiers) expect(Math.abs((100 * (r.tiers[t.name] ?? 0)) / r.ids.length - t.pct), t.name).toBeLessThan(1);
    expect(LIST_RULES.collector.maxPacks).toBe(LIST_RULES.crown.maxPacks);
  });

  it("never lists a card three other packs can already draw", () => {
    const cards = [...stock(120), ...stock(5, 3).map((c) => ({ ...c, id: `x${c.id}`, key: `x${c.key}` }))];
    expect(pickList(input(cards)).ids.some((id) => id.startsWith("x"))).toBe(false);
  });

  it("changes most of the list every morning, longest away first", () => {
    const cards = stock(120);
    const key = new Map(cards.map((c) => [c.id, c.key]));
    const first = pickList(input(cards));
    const yesterday = new Set(first.ids.map((id) => key.get(id)!));
    const seen = new Map([...yesterday].map((k) => [k, 1e12]));
    const next = pickList(input(cards, { current: first.ids, seen, yesterday, now: 1e12 + 24 * 3600_000 }));
    expect(next.newPct!).toBeGreaterThanOrEqual(75); // the aim is 90; the EV steer may keep a few
    expect(next.evPct!).toBeCloseTo(rule.aimPct, 0);
    expect(next.ids).toHaveLength(rule.size);
  });

  it("during the day only replaces what was pulled, and keeps the EV after a big hit leaves", () => {
    const cards = stock(120);
    const by = new Map(cards.map((c) => [c.id, c]));
    const first = pickList(input(cards));
    const top = [...first.ids].sort((a, b) => by.get(b)!.v - by.get(a)!.v)[0];
    const left = cards.filter((c) => c.id !== top);
    const r = pickList(input(left, { current: first.ids, seen: new Map(first.ids.map((id) => [by.get(id)!.key, 1e12])), now: 1e12 + 3600_000 }));
    expect(r.ids).not.toContain(top);
    expect(r.ids).toHaveLength(rule.size);
    expect(r.evPct!).toBeCloseTo(rule.aimPct, 0);
    expect(r.added.length).toBeLessThan(20);
  });

  it("lists fewer cards rather than break a rule when stock is thin", () => {
    const cards = stock(20);
    const r = pickList(input(cards));
    expect(r.ids.length).toBeLessThan(rule.size);
    expect(r.jpPct).toBeLessThanOrEqual((100 * rule.size * 0.4) / r.ids.length);
  });
});

// Trevor, Dec 26 2026: "Each pack should have a consistent slope of tier values and percentages" (tapped "Yes, one ladder for every pack").
describe("the tier ladder", () => {
  const LADDER_PACKS: [string, number, number[]][] = [
    ["pixel", 400, [0, 260, 400, 600, 1000, 4000]],
    ["sapphire", 350, [0, 230, 350, 525, 875, 3500]],
    ["ember", 1000, [0, 650, 1000, 1500, 2500, 10_000]],
    ["cobalt", 1000, [0, 650, 1000, 1500, 2500, 10_000]],
    ["crown", 2500, [0, 1625, 2500, 3750, 6250, 25_000]],
    ["gold", 3500, [0, 2275, 3500, 5250, 8750, 35_000]],
    ["emerald", 1500, [0, 975, 1500, 2250, 3750, 15_000]],
  ];
  /** `n` cards in every band of a pack's ladder, `each` copies of a printing; the Mythics are only just past the cutoff. */
  function ladderStock(id: string, price: number, n: number, over: Partial<ListCard> = {}, each = 1): ListCard[] {
    const rule = listRule(id, price), r = seeded(5);
    const jpEvery = rule.maxJapanesePct >= 100 ? 1 : rule.maxJapanesePct ? 4 : Infinity;
    return rule.tiers.flatMap((t, b) => {
      const lo = Math.max(t.min, rule.minBits), hi = b === rule.tiers.length - 1 ? lo * 1.4 : b === rule.tiers.length - 2 ? lo * 2 : rule.tiers[b + 1].min;
      return Array.from({ length: Math.ceil((n * t.pct) / 100) * 2 }, (_, i) => ({ id: `${id}${b}-${i}`, key: `${id}${b}-${Math.floor(i / each)}`, v: Math.round(lo + (hi - 1 - lo) * r()), jp: i % jpEvery === 0, others: 1, ...over }));
    });
  }
  const pick = (id: string, price: number, cards: ListCard[], size: number, over = {}) => pickList({ rule: { ...listRule(id, price), size }, priceBits: price, cards, current: [], seen: new Map(), yesterday: null, now: 1e12, rand: seeded(), ...over });

  it("adds up to 100% and starts every tier at the same multiple of the price", () => {
    expect(LADDER.reduce((s, t) => s + t.pct, 0)).toBeCloseTo(100, 6);
    for (const [id, price, mins] of LADDER_PACKS) {
      expect(listRule(id, price).tiers.map((t) => t.min)).toEqual(mins);
      expect(listRule(id, price).maxBits).toBe(price * 20);
    }
    expect(listRule("crown", 3000).tiers.map((t) => t.min)).toEqual([0, 1950, 3000, 4500, 7500, 30_000]); // follows a new list price
    expect(listRule("collector", 9999)).toBe(LIST_RULES.collector); // Collector and Chase keep their own
  });

  it("every pack gets the same odds at the same value", () => {
    for (const [id, price] of LADDER_PACKS) {
      const cards = ladderStock(id, price, 400);
      const by = new Map(cards.map((c) => [c.id, c]));
      const r = pick(id, price, cards, 300);
      expect(r.ids, id).toHaveLength(300);
      expect(r.evPct!, id).toBeGreaterThan(96.5);
      expect(r.evPct!, id).toBeLessThan(97.5);
      for (const t of LADDER) expect(Math.abs((100 * (r.tiers[t.name] ?? 0)) / 300 - t.pct), `${id} ${t.name}`).toBeLessThanOrEqual(1.5);
      expect(r.tiers.Mythic, id).toBe(1);
      expect(r.jpPct, id).toBeLessThanOrEqual(listRule(id, price).maxJapanesePct);
      expect(r.ids.every((x) => by.get(x)!.v >= listRule(id, price).minBits && by.get(x)!.v <= price * 20), id).toBe(true);
    }
  });

  it("holds up to 3 copies of a card, and different cards come first", () => {
    const cards = ladderStock("gold", 3500, 400, {}, 5);
    const by = new Map(cards.map((c) => [c.id, c]));
    const n = new Map<string, number>();
    for (const id of pick("gold", 3500, cards, 300).ids) n.set(by.get(id)!.key, (n.get(by.get(id)!.key) ?? 0) + 1);
    expect(Math.max(...n.values())).toBeLessThanOrEqual(3);
    const roomy = ladderStock("gold", 3500, 900, {}, 2); // two copies each, more than enough different cards
    const key = new Map(roomy.map((c) => [c.id, c.key]));
    const ids = pick("gold", 3500, roomy, 300).ids;
    expect(new Set(ids.map((id) => key.get(id))).size).toBeGreaterThan(270);
  });

  it("leaves another pack's Mythic alone", () => {
    const cards = ladderStock("gold", 3500, 400);
    const mythics = cards.filter((c) => c.v >= 35_000);
    for (const m of mythics.slice(1)) m.chaseOf = true;
    const r = pick("gold", 3500, cards, 300);
    expect(r.ids.filter((id) => mythics.some((m) => m.id === id))).toEqual([mythics[0].id]);
  });

  it("its Mythic is one no other pack can draw whenever there is one (Trevor, Dec 27 2026)", () => {
    const cards = ladderStock("gold", 3500, 400).map((c) => (c.v >= 35_000 ? { ...c, others: 1 } : c));
    const top = (over: Partial<ListCard>[]) => { const more = over.map((o, i) => ({ id: `own${i}`, key: `own${i}`, v: 36_000, jp: false, others: 0, ...o })); const r = pick("gold", 3500, [...cards, ...more], 300); return { r, ids: r.ids.filter((id) => (more.find((c) => c.id === id) ?? cards.find((c) => c.id === id))!.v >= 35_000) }; };
    expect(top([{}]).ids).toEqual(["own0"]);
    expect(top([{ slab: true, others: 2, v: 45_000 }, {}]).ids).toEqual(["own1"]); // a slab two packs share waits too
    expect(top([]).r.tiers.Mythic).toBe(1); // only shared ones left: one of those, and the other lists give it up
    // Any list leaves another pack's Mythic alone, Collector and Chase included.
    expect(pickList(input(stock(120).map((c) => (c.v >= 10_000 ? { ...c, others: 0, chaseOf: true } : c)))).tiers.Mythic ?? 0).toBe(0);
  });

  it("changes nothing for a pack until its list is on: a timed Mythic goes in the usual way", () => {
    expect(isListPack("gold", {})).toBe(false);
    expect(isListPack("gold", { SITE_LIST_PACKS: "gold:staff" })).toBe(false); // customers still draw Gold's own pool
    expect(isListPack("gold", { SITE_LIST_PACKS: "gold:on" })).toBe(true);
    expect(isListPack("collector", {})).toBe(true); // Collector and Chase as before
    expect(isListPack("prism", {})).toBe(false);
    expect(spotlightLock("gold", "x")).toBe(`${SPOTLIGHT_LOCK}x`);
    expect(spotlightLock("chase", "x")).toBe(`${LIST_CHASE_LOCK}x`);
  });

  it("one Mythic for 300 packs, and together they stay near 5% of the value", () => {
    const cards = [...ladderStock("cobalt", 1000, 1000).filter((c) => c.v < 10_000), ...Array.from({ length: 6 }, (_, i) => ({ id: `m${i}`, key: `m${i}`, v: 11_000 + i * 100, jp: false, others: 1 }))];
    expect(pick("cobalt", 1000, cards, 600).tiers.Mythic).toBe(2);
    expect(pick("cobalt", 1000, cards, 200).tiers.Mythic).toBe(1); // always at least one
    const big = cards.map((c) => (c.v >= 10_000 ? { ...c, v: 19_000 } : c));
    expect(pick("cobalt", 1000, big, 600).tiers.Mythic).toBe(1); // two of these would be over 5%
    expect(pick("cobalt", 1000, big, 200).tiers.Mythic ?? 0).toBe(0); // one alone would be 9.5%
  });

  it("the list is as long as its thinnest tier allows, so no tier runs short", () => {
    const rule = listRule("crown", 2500);
    const cards = ladderStock("crown", 2500, 400).map((c) => ({ ...c, jp: false }));
    const size = autoListSize(rule, cards);
    expect(size).toBeGreaterThan(690); // 2 x 400 in every tier, less 10%
    expect(size).toBeLessThanOrEqual(900);
    const legends = cards.filter((c) => c.v >= 6250 && c.v < 25_000);
    const thin = cards.filter((c) => !legends.slice(10).includes(c)); // 10 Legendaries at 3.7% carry 270 cards
    expect(autoListSize(rule, thin)).toBe(243);
    expect(pick("crown", 2500, thin, 243).tiers.Legendary).toBe(9);
    // A fourth copy of a card and another pack's Mythic add no room.
    expect(autoListSize(rule, [...thin, ...[1, 2, 3, 4].map((i) => ({ ...legends[0], id: `dup${i}` }))])).toBe(Math.floor((12 / 0.037) * 0.9));
    expect(autoListSize(listRule("sapphire", 350), ladderStock("sapphire", 350, 400, { jp: true }))).toBe(100); // English only: Japanese cards add none
  });

  it("says each pack's languages and copies as they are", () => {
    expect(listLanguage("sapphire")).toEqual({ englishOnly: true, maxJapanesePct: null });
    expect(listLanguage("ember")).toEqual({ englishOnly: false, maxJapanesePct: null });
    expect(listLanguage("crown")).toEqual({ englishOnly: false, maxJapanesePct: 40 });
    const line = readFileSync("app/site/partials/how-it-works.html", "utf8").split("\n").find((l) => l.includes("Card Lists:"))!;
    expect(withListCopy(line, true, { SITE_LIST_PACKS: "collector:on,chase:on" })).toContain("the Collector Pack and the Chase Pack each draw from a published list of cards picked from Cardbit's pools. Every card on a list is different. Many");
    expect(withListCopy(line, true, { SITE_LIST_PACKS: "crown:on" })).toContain("the Crown Pack draws from a published list of cards picked from Cardbit's pools. A list holds at most 3 copies of the same card.");
    expect(withListCopy(line, true, { SITE_LIST_PACKS: "collector:on,chase:on,crown:on" })).toContain("Every card on the list of the Collector Pack and the Chase Pack is different; the other lists hold at most 3 copies of the same card.");
    expect(withListCopy(line, true, { SITE_LIST_PACKS: "collector:on,chase:on" })).toContain("during the day. During a Slab Invasion, graded slabs take some of the places. Only");
    expect(withListCopy(line, true, { SITE_LIST_PACKS: "collector:on,chase:on", SITE_SLAB_EMPTY_MYTHIC: "chase" })).toContain("The Chase Pack's list can hold a few graded slabs at any time, and more take places on the lists during a Slab Invasion.");
    expect(withListCopy(line, true, { SITE_LIST_PACKS: "chase:on,crown:on", SITE_SLAB_EMPTY_MYTHIC: "chase" })).toContain("The lists of the Chase Pack and the Crown Pack can hold a few graded slabs at any time");
    // Mondays, with no other list on: the Madness Box has its own section, so this paragraph names nothing and goes.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-04T18:00:00Z") });
    try {
      expect(withListCopy(line, true, { SITE_MADNESS: "on" })).not.toContain("Card Lists:");
      expect(withListCopy(line, true, { SITE_MADNESS: "on", SITE_LIST_PACKS: "crown:on" })).toContain("the Crown Pack draws from a published list");
    } finally { vi.useRealTimers(); }
    vi.stubEnv("SITE_LIST_PACKS", "crown:on");
    expect(siteFacts(false)).toMatch(/The Crown Pack draws from a published list of at least 100 cards.*at most 3 copies of the same card.*Uncommon from 0\.65x, Rare from 1x, Epic from 1\.5x, Legendary from 2\.5x, Mythic from 10x/);
    vi.unstubAllEnvs();
  });

  it("Chase keeps its Legendaries and Mythic until they are pulled, even with few cheap cards in stock (Jan 1 2027)", () => {
    const chase = LIST_RULES.chase, r = seeded(3);
    const band = (n: number, lo: number, hi: number, t: string) => Array.from({ length: n }, (_, i): ListCard => ({ id: `${t}${i}`, key: `${t}${i}`, v: Math.round(lo + (hi - lo) * r()), jp: false, others: 1 }));
    // The stock that day: about 100 Commons where a list of 250 wanted 101.
    let cards = [...band(104, 2400, 3820, "c"), ...band(75, 3825, 5990, "u"), ...band(56, 6000, 10_000, "r"), ...band(40, 10_200, 17_400, "e"), ...band(8, 20_000, 25_000, "l"), ...band(1, 54_600, 54_600, "m")];
    let current: string[] = [];
    const rand = seeded(5), seen = new Map<string, number>();
    for (let k = 0; k < 20; k++) {
      const pulled = new Set(k % 2 ? current.filter(() => rand() < 3 / 250) : []);
      cards = cards.filter((c) => !pulled.has(c.id));
      const live = current.filter((id) => !pulled.has(id));
      const size = autoListSize(chase, cards, k ? 200 : null);
      const out = pickList(input(cards, { rule: { ...chase, size }, priceBits: 6000, current: live, seen, rand, driftPct: 1 }));
      expect(out.evPct!).toBeGreaterThan(chase.loPct);
      expect(out.evPct!).toBeLessThan(chase.hiPct);
      expect(out.removed.filter((id) => live.includes(id) && /^[lm]/.test(id))).toHaveLength(0);
      expect(out.tiers.Legendary).toBeGreaterThanOrEqual(3);
      if (cards.some((c) => c.id === "m0")) expect(out.tiers.Mythic).toBe(1);
      current = out.ids;
    }
  });

  it("Crown keeps both Mythics when the list gets a little shorter (Detective Pikachu, Jan 1 2027)", () => {
    const crown = listRule("crown", 2500), r = seeded(9);
    const band = (n: number, lo: number, hi: number, t: string) => Array.from({ length: n }, (_, i): ListCard => ({ id: `${t}${i}`, key: `${t}${i}`, v: Math.round(lo + (hi - lo) * r()), jp: false, others: 1 }));
    const cards = [...band(260, 1000, 1620, "c"), ...band(190, 1625, 2495, "u"), ...band(120, 2500, 3740, "r"), ...band(60, 3750, 6200, "e"), ...band(26, 6250, 16_000, "l"), ...[27_175, 30_350, 25_600].map((v, i): ListCard => ({ id: `m${i}`, key: `m${i}`, v, jp: false, others: 0 }))];
    const go = (size: number, current: string[]) => pickList(input(cards, { rule: { ...crown, size }, priceBits: 2500, current, driftPct: 1 }));
    const first = go(470, []);
    expect(first.tiers.Mythic).toBe(2);
    let current = first.ids;
    const mythics = current.filter((id) => id.startsWith("m"));
    for (const size of [455, 440, 452, 430, 460]) {
      const out = go(size, current);
      for (const id of mythics) expect(out.ids).toContain(id);
      expect(out.tiers.Mythic).toBe(2);
      expect(out.evPct!).toBeLessThan(crown.hiPct);
      expect(out.evPct!).toBeGreaterThan(crown.loPct);
      current = out.ids;
    }
  });

  // Jan 2 2027, 1:47 and 2:23 AM CT: cards on their way from Gold to Grail weren't counted as stock, so Crown's list went
  // 548 -> 283 and back twice, and ten top cards left it each time with nobody pulling them.
  const few = (n: number, lo: number, hi: number, t: string, over: Partial<ListCard> = {}) => { const r = seeded(n + lo); return Array.from({ length: n }, (_, i): ListCard => ({ id: `${t}${i}`, key: `${t}${i}`, v: Math.round(lo + (hi - lo) * r()), jp: false, others: 1, ...over })); };
  const stock = () => [...few(300, 1000, 1620, "c"), ...few(220, 1625, 2495, "u"), ...few(140, 2500, 3740, "r"), ...few(80, 3750, 6200, "e"), ...few(22, 6250, 12_000, "l"), ...few(1, 30_350, 30_350, "m")];

  it("doesn't get shorter or lose top cards when part of the stock is away for a while (Crown, Jan 2 2027)", () => {
    const crown = listRule("crown", 2500), cards = stock(), size = autoListSize(crown, cards);
    const first = pickList(input(cards, { rule: { ...crown, size }, priceBits: 2500, current: [] }));
    expect(size).toBeGreaterThan(450);
    const away = new Set(cards.filter((c) => c.id.startsWith("l")).slice(0, 11).map((c) => c.id));
    const left = cards.filter((c) => !away.has(c.id));
    expect(autoListSize(crown, left, size)).toBeLessThan(300); // what it did
    const held = autoListSize(crown, left, size, first.ids);
    const live = first.ids.filter((id) => !away.has(id));
    expect(held).toBe(live.length);
    const out = pickList(input(left, { rule: { ...crown, size: held }, priceBits: 2500, current: first.ids, driftPct: 1 }));
    for (const id of live.filter((x) => /^[lm]/.test(x))) expect(out.ids).toContain(id);
    expect(out.evPct!).toBeGreaterThan(crown.loPct);
    expect(out.evPct!).toBeLessThan(crown.hiPct);
    // The morning change may still make it shorter, and cards that come back make it as long as before.
    expect(autoListSize(crown, left, size, [])).toBeLessThan(300);
    expect(autoListSize(crown, cards, held, out.ids)).toBe(size);
  });

  it("a bigger slab waits for an empty place: listed top slabs and singles stay, except in a Slab Invasion or at the morning change", () => {
    const crown = listRule("crown", 2500), size = 400;
    const slabs = few(9, 6500, 8000, "s", { slab: true }), cards = [...stock(), ...slabs];
    const go = (pool: ListCard[], current: string[], over = {}) => pickList(input(pool, { rule: { ...crown, size }, priceBits: 2500, current, driftPct: 1, ...over }));
    const first = go(cards, []);
    const tops = first.ids.filter((id) => /^[slm]/.test(id));
    expect(tops.filter((id) => id.startsWith("s"))).toHaveLength(9);
    const more = [...cards, ...few(12, 9000, 16_000, "big", { slab: true })];
    const out = go(more, first.ids);
    for (const id of tops) expect(out.ids).toContain(id);
    expect(out.ids.some((id) => id.startsWith("big"))).toBe(false);
    // One is pulled: the biggest slab takes that place, and only that one.
    const next = go(more.filter((c) => c.id !== tops[0]), first.ids);
    expect(next.ids.filter((id) => id.startsWith("big"))).toHaveLength(1);
    for (const id of tops.slice(1)) expect(next.ids).toContain(id);
    expect(go(more, first.ids, { slabWave: true }).ids.filter((id) => id.startsWith("big")).length).toBeGreaterThan(5);
    expect(go(more, first.ids, { yesterday: new Set(first.ids) }).ids.filter((id) => id.startsWith("big")).length).toBeGreaterThan(5);
  });
});
