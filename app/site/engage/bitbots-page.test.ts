import { describe, expect, it } from "vitest";
import { bitbotList, bitbotsMain, howToGet } from "./bitbots-page.server";
import { ICONS } from "../../lib/cardbit-levels";

describe("BitBots page", () => {
  const bots = bitbotList((f) => `/site/assets/${f}`, 100);
  it("lists every BitBot once, on the right shelf", () => {
    expect(bots).toHaveLength(ICONS.length);
    expect(new Set(bots.map((b) => b.id)).size).toBe(bots.length);
    expect(bots.filter((b) => b.shelf === "pass").map((b) => b.id)).toEqual(["pulsaroo", "voltara", "supernoxx"]);
    expect(bots.find((b) => b.id === "ripsnap")).toMatchObject({ shelf: "mission", mission: "packs-50", how: "Open 50 Paid Packs" });
    expect(bots.find((b) => b.id === "latch-mythic")).toMatchObject({ shelf: "level", how: "Reach Level 50", xpNeeded: 42400 });
    expect(bots.find((b) => b.id === "latch")).toMatchObject({ how: "Free From Level 1", xpNeeded: null });
    expect(howToGet(ICONS.find((i) => i.id === "baublebit")!)).toContain("Holiday Tree");
  });
  it("hides the Level 55 to 100 BitBots while levels stop at 50 (Dec 30 2026)", () => {
    const old = bitbotList((f) => `/site/assets/${f}`, 50);
    const added = bots.filter((b) => !old.some((o) => o.id === b.id));
    expect(added).toHaveLength(10);
    expect(added[0]).toMatchObject({ id: "orbitick", how: "Reach Level 55", xpNeeded: 59900 });
    expect(added.at(-1)).toMatchObject({ id: "cosmonarch", how: "Reach Level 100", xpNeeded: 498650 });
  });
  it("draws a tile per BitBot and the sign-in button only when signed out", () => {
    const out = bitbotsMain(bots, false), inn = bitbotsMain(bots, true);
    expect(out.match(/class="bb-slot"/g)).toHaveLength(bots.length);
    expect(out).toContain("Sign In to Collect");
    expect(inn).not.toContain("Sign In to Collect");
    expect(inn).toContain('data-bb-filter="owned"');
  });
});
