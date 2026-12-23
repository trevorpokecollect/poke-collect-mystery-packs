import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { siteFacts } from "../help/facts.server";
import { drawsFromList, LIST_RULES, listEvPct, listMode, listPackIds, pickList, withListCopy, type ListCard } from "./pick-list";

const rule = LIST_RULES.collector;
// A repeatable shuffle, so a failing pick can be read again.
const seeded = (s = 7) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
/** `n` different cards per value band, a third of them Japanese. */
function stock(n: number, others = 1): ListCard[] {
  const bands: [number, number][] = [[600, 1150], [1150, 1700], [1700, 2300], [2300, 4000], [4000, 20000]];
  const r = seeded(11);
  return bands.flatMap(([lo, hi], b) => Array.from({ length: b < 2 ? n * 3 : n }, (_, i) => ({ id: `c${b}-${i}`, key: `k${b}-${i}`, v: Math.round(lo + (hi - 1 - lo) * r()), jp: i % 3 === 0, others })));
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
    expect(siteFacts(false)).toMatch(/published list of up to 300 cards/);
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
