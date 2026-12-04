import { describe, expect, it } from "vitest";
import { TIPS, TIP_PREFIX, nextTip, tipLink, tipMinutes, tipsOn } from "./chat-tips.server";

const all = { env: { CARDBIT_SITE: "on", SITE_CHAT: "on", CARDBIT_SPARKS: "on", CARDBIT_SPINNER: "on", CARDBIT_LEADERBOARD: "on", SITE_PASS_PROVIDER: "stripe" } as NodeJS.ProcessEnv, giveawayOn: true };

describe("Cardbit Tips copy", () => {
  it("fits the chat limit, uses site paths and unique ids", () => {
    expect(new Set(TIPS.map((t) => t.id)).size).toBe(TIPS.length);
    for (const t of TIPS) {
      expect([...t.body].length, t.id).toBeLessThanOrEqual(280);
      expect(t.link, t.id).toMatch(/^\/(?![/\\])/);
      expect(t.cta.length, t.id).toBeGreaterThan(0);
      // Customer copy says Cardbits, never "credits" or "coins"; no dollar values.
      expect(t.body, t.id).not.toMatch(/\bcredits?\b|\bcoins?\b|\$\d/i);
    }
    for (const id of ["pokedex", "missions", "giveaway", "pass"]) expect(TIPS.some((t) => t.id === id)).toBe(true);
  });
  it("links stored tip messages back to their feature", () => {
    expect(tipLink(TIP_PREFIX + "pokedex")).toEqual({ cta: "Open My Pokédex", link: "/pokedex" });
    expect(tipLink(TIP_PREFIX + "retired-tip")).toBeNull();
    expect(tipLink("cust_1")).toBeNull();
    expect(tipLink("staff:me@x.test")).toBeNull();
  });
});

describe("Cardbit Tips rotation", () => {
  it("rotates in order and wraps", () => {
    expect(nextTip(null, all)?.id).toBe(TIPS[0].id);
    expect(nextTip(TIPS[0].id, all)?.id).toBe(TIPS[1].id);
    expect(nextTip(TIPS[TIPS.length - 1].id, all)?.id).toBe(TIPS[0].id);
    expect(nextTip("unknown", all)?.id).toBe(TIPS[0].id);
  });
  it("skips features that are switched off", () => {
    const off = { env: { SITE_CHAT: "on", SITE_SOCIAL: "off" } as NodeJS.ProcessEnv, giveawayOn: false };
    const seen = new Set<string>();
    let id: string | null = null;
    for (let i = 0; i < TIPS.length * 2; i++) { id = nextTip(id, off)!.id; seen.add(id); }
    for (const gated of ["giveaway", "friends", "sparks", "leaderboard", "spins"]) expect(seen.has(gated), gated).toBe(false);
    expect(seen.has("pokedex")).toBe(true);
  });
  it("is off unless chat is on, with a sane gap", () => {
    expect(tipsOn({ SITE_CHAT: "on" } as NodeJS.ProcessEnv)).toBe(true);
    expect(tipsOn({ SITE_CHAT: "on", SITE_CHAT_TIPS: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(tipsOn({} as NodeJS.ProcessEnv)).toBe(false);
    expect(tipMinutes({} as NodeJS.ProcessEnv)).toBe(60);
    expect(tipMinutes({ SITE_CHAT_TIPS_MINUTES: "30" } as NodeJS.ProcessEnv)).toBe(30);
    expect(tipMinutes({ SITE_CHAT_TIPS_MINUTES: "1" } as NodeJS.ProcessEnv)).toBe(60);
  });
});
