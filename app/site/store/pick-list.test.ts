import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { siteFacts } from "../help/facts.server";
import { autoListSize, drawsFromList, LIST_RULES, listEvPct, listMode, listPackIds, pickList, withListCopy, type ListCard } from "./pick-list";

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
    expect(listMode("gold", { SITE_LIST_PACKS: "gold:on" })).toBe("off"); // no rules written for it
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

  it("Chase's list follows the stock: every eligible card but 10%, from 250 up to 600, and holds still for small moves", () => {
    const chase = LIST_RULES.chase;
    const mk = (n: number, extra: Partial<ListCard> = {}) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, key: `a${i}`, v: 2400 + (i % 400) * 100, jp: false, others: 1, ...extra }));
    expect(autoListSize(chase, mk(350))).toBe(315);
    expect(autoListSize(chase, mk(100))).toBe(250); // never under 250
    expect(autoListSize(chase, mk(900))).toBe(600); // nor over 600
    expect(autoListSize(chase, mk(353), 315)).toBe(315); // 317 is under 5 away: keeps 315
    expect(autoListSize(chase, mk(360), 315)).toBe(324);
    // Copies of one card count once; cards it can't take (too cheap, in 3 packs, slabs) don't count.
    const twice = [...mk(350), ...mk(350).map((c) => ({ ...c, id: `b${c.id}` }))];
    expect(autoListSize(chase, twice)).toBe(315);
    expect(autoListSize(chase, [...mk(350), ...mk(50, { v: 1000 }).map((c) => ({ ...c, key: `x${c.key}` })), ...mk(50, { others: 3 }).map((c) => ({ ...c, key: `y${c.key}` })), ...mk(50, { slab: true }).map((c) => ({ ...c, key: `z${c.key}` }))])).toBe(315);
    expect(autoListSize(LIST_RULES.collector, mk(900))).toBe(400); // Collector keeps its set size
  });

  it("never lists a second Mythic when the list grows past 375 cards", () => {
    const chase = { ...LIST_RULES.chase, size: 500 };
    const vals = [...Array.from({ length: 220 }, (_, i) => 2400 + i * 2), ...Array.from({ length: 160 }, (_, i) => 3825 + i * 13), ...Array.from({ length: 110 }, (_, i) => 6000 + i * 38), ...Array.from({ length: 30 }, (_, i) => 10_200 + i * 300), ...Array.from({ length: 20 }, (_, i) => 20_000 + i * 50), 50_000, 50_100, 50_200];
    const cards = vals.map((v, i) => ({ id: `m${i}`, key: `m${i}`, v, jp: false, others: 1 }));
    const r = pickList({ rule: chase, priceBits: 6000, cards, current: [], seen: new Map(), yesterday: null, now: 0 });
    expect(r.tiers.Mythic).toBe(1);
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

  it("never lists a card two other packs can already draw", () => {
    const cards = [...stock(120), ...stock(5, 2).map((c) => ({ ...c, id: `x${c.id}`, key: `x${c.key}` }))];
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
