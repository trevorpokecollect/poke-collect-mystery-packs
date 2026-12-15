import { describe, expect, it } from "vitest";
import { BLEND_MIN_SOURCE_PACKS, blendConfig, blendLockIds, blendState, isBlend } from "./blend";

const env = { SITE_BLEND_PACKS: "mega=bit,amethyst,prism" };
const packs = [
  { id: "bit", cardsPerPack: 1, active: true },
  { id: "amethyst", cardsPerPack: 1, active: true },
  { id: "prism", cardsPerPack: 5, active: true },
];
let n = 0;
const copies = (packId: string, count: number, value: number) =>
  Array.from({ length: count }, () => ({ id: `c${String(++n).padStart(5, "0")}`, packId, printingKey: `p${n}`, value }));
// Distinct printings, so packs left = floor(cards / cardsPerPack).
const left = (pool: readonly { printingKey: string }[], pack: { cardsPerPack: number }) => Math.floor(pool.length / pack.cardsPerPack);
const val = (c: { value: number }) => c.value;

describe("shared-pool packs", () => {
  it("reads config", () => {
    expect(blendConfig(env).get("mega")).toEqual(["bit", "amethyst", "prism"]);
    expect(blendConfig({}).size).toBe(0);
    expect(isBlend("mega", env)).toBe(true);
    expect(isBlend("bit", env)).toBe(false);
    expect(blendConfig({ SITE_BLEND_PACKS: "mega=mega,bit" }).get("mega")).toEqual(["bit"]);
    expect(blendLockIds("mega", env)).toEqual(["amethyst", "bit", "mega", "prism"]);
  });

  it("draws from the union of its own chases and every lending source, in copy id order", () => {
    const pooled = [...copies("bit", 100, 245), ...copies("amethyst", 100, 490), ...copies("prism", 250, 240), ...copies("mega", 2, 15000), ...copies("gold", 5, 9999)];
    const st = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, [...pooled].reverse(), val, left, env);
    expect(st.lending).toEqual(["bit", "amethyst", "prism"]);
    expect(st.pool).toHaveLength(452);
    expect(st.pool.some((c) => c.packId === "gold")).toBe(false);
    expect(st.pool.map((c) => c.id)).toEqual([...st.pool.map((c) => c.id)].sort());
    // (100*245 + 100*490 + 250*240 + 2*15000) / (452 * 400)
    expect(st.evPct).toBeCloseTo((100 * 163500) / (452 * 400), 5);
    expect(st.outOfBand).toBe(true); // ~90% is below the 95% floor
  });

  it("stops borrowing from a thin source and flags EV outside the band (no pause unless SITE_BLEND_PAUSE=on)", () => {
    const pooled = [...copies("bit", 300, 400), ...copies("amethyst", 300, 400), ...copies("prism", 5 * (BLEND_MIN_SOURCE_PACKS - 1), 100)];
    const st = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, pooled, val, left, env);
    expect(st.resting).toEqual(["prism"]);
    expect(st.pool.every((c) => c.packId !== "prism")).toBe(true);
    expect(st.evPct).toBeCloseTo(100, 5);
    expect(st.outOfBand).toBe(true); // 100% is over the 98.89% ceiling
    expect(st.paused).toBe(false); // keeps selling; the automatic Reshuffle fixes the EV (Dec 15 2026)
    expect(blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, pooled, val, left, { ...env, SITE_BLEND_PAUSE: "on" }).paused).toBe(true);
    const ok = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, packs, pooled.map((c) => ({ ...c, value: 390 })), val, left, env);
    expect(ok.evPct).toBeCloseTo(97.5, 5);
    expect(ok.outOfBand).toBe(false);
  });

  it("skips inactive or ended sources", () => {
    const pooled = [...copies("bit", 200, 390), ...copies("amethyst", 200, 390)];
    const ended = [{ id: "bit", cardsPerPack: 1, active: false }, { id: "amethyst", cardsPerPack: 1, active: true, limitedEnds: true, limitedUntil: new Date(0) }];
    const st = blendState({ id: "mega", priceBits: 400, cardsPerPack: 1 }, ended, pooled, val, left, env);
    expect(st.lending).toEqual([]);
    expect(st.resting).toEqual(["bit", "amethyst", "prism"]);
    expect(st.pool).toHaveLength(0);
    expect(st.outOfBand).toBe(true);
  });
});
