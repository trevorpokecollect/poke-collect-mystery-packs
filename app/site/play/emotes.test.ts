import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ICONS } from "../../lib/cardbit-levels";
import { EMOTES, emoteCharacter, emoteLock, emoteStillUrl, emoteTray, emoteUrl, groupReactions, parseArt } from "./emotes";

const ctx = (o: Partial<Parameters<typeof emoteLock>[1]> = {}) => ({ level: 1, tier: null, missions: new Set<string>(), bought: new Set<string>(), ...o });

describe("emote reactions (Dec 1 2026)", () => {
  it("has animated and still art for every BitBot and emote", () => {
    for (const i of ICONS)
      for (const e of EMOTES) {
        expect(existsSync(`public${emoteUrl(`${i.id}-${e.id}`)}`), `${i.id}-${e.id}`).toBe(true);
        expect(existsSync(`public${emoteStillUrl(`${i.id}-${e.id}`)}`), `still ${i.id}-${e.id}`).toBe(true);
      }
  });
  it("gives everyone the starter set and unlocks the rest by level, mission and Sparks", () => {
    const unlocked = (c: ReturnType<typeof ctx>) => EMOTES.filter((e) => !emoteLock(e, c)).map((e) => e.id);
    expect(unlocked(ctx())).toEqual(["hype", "love", "sad"]);
    expect(unlocked(ctx({ level: 5 }))).toEqual(["hype", "love", "sad", "think"]);
    expect(unlocked(ctx({ level: 10, missions: new Set(["packs-10"]) }))).toEqual(["hype", "love", "sad", "think", "lol", "cool"]);
    expect(unlocked(ctx({ bought: new Set(["shock"]) }))).toContain("shock");
    expect(emoteLock(EMOTES.find((e) => e.id === "shock")!, ctx())).toMatchObject({ code: "sparks" });
  });
  it("keeps the Pack Pass perk: Pro and Ultimate unlock every everyday emote, Legendary is Ultimate only", () => {
    const ids = (tier: string) => EMOTES.filter((e) => !emoteLock(e, ctx({ tier }))).map((e) => e.id);
    expect(ids("plus")).toEqual(["hype", "love", "sad"]);
    expect(ids("pro")).toEqual(EMOTES.filter((e) => e.id !== "legend").map((e) => e.id));
    expect(ids("ultimate")).toEqual(EMOTES.map((e) => e.id));
  });
  it("performs emotes as the icon's BitBot (Latch for initials and old emote icons resolve)", () => {
    expect(emoteCharacter(null)).toBe("latch");
    expect(emoteCharacter("zappix")).toBe("zappix");
    expect(emoteCharacter("latch-gold-love")).toBe("latch-gold");
    expect(emoteCharacter("latch-holo-club")).toBe("latch-holo");
    expect(emoteCharacter("nope")).toBe("latch");
    const t = emoteTray(ctx({ tier: "pro" }), "mossbit-lol");
    expect(t.character).toBe("mossbit");
    expect(t.emotes.find((e) => e.id === "lol")).toMatchObject({ unlocked: true, viaPass: true, art: "mossbit-lol" });
    expect(t.emotes.find((e) => e.id === "hype")).toMatchObject({ unlocked: true, viaPass: false });
  });
  it("parses art ids and groups reactions with the viewer's pick", () => {
    expect(parseArt("latch-gold-hype")).toEqual({ character: "latch-gold", emote: "hype" });
    expect(parseArt("latch-nope")).toBeNull();
    const g = groupReactions([
      { customerId: "a", emote: "love", art: "latch-love", createdAt: new Date(1) },
      { customerId: "b", emote: "love", art: "zappix-love", createdAt: new Date(2) },
      { customerId: "c", emote: "hype", art: "latch-hype", createdAt: new Date(3) },
      { customerId: "d", emote: "bogus", art: "x", createdAt: new Date(4) },
    ], "a");
    expect(g.map((x) => [x.emote, x.n, x.mine, x.art])).toEqual([["love", 2, true, "zappix-love"], ["hype", 1, false, "latch-hype"]]);
  });
});
