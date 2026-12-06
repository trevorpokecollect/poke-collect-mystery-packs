import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ICONS } from "../../lib/cardbit-levels";
import { PASS_FRAME_SM_URLS, PASS_FRAME_URLS, PASS_ICON_URLS, PASS_ICONS, isPassIcon, passIconAllowed, passIconLock, passPicker, shownIcon, withPassIconUrls } from "./pass-icons";

describe("Pack Pass emotes", () => {
  it("has 5 emotes per character (4 for every plan + Legendary) and every file exists", () => {
    expect(PASS_ICONS).toHaveLength(ICONS.length * 5);
    for (const p of PASS_ICONS) expect(existsSync(`public${PASS_ICON_URLS[p.id]}`)).toBe(true);
    for (const u of [...Object.values(PASS_FRAME_URLS), ...Object.values(PASS_FRAME_SM_URLS)]) expect(existsSync(`public${u}`)).toBe(true);
  });
  it("unlocks by tier: Legendary only on Ultimate, nothing without a plan", () => {
    expect(passIconAllowed("zappix-hype", "plus")).toBe(false);
    expect(passIconAllowed("zappix-hype", "pro")).toBe(true);
    expect(passIconAllowed("zappix-legend", "pro")).toBe(false);
    expect(passIconAllowed("zappix-legend", "ultimate")).toBe(true);
    expect(passIconAllowed("latch-gold-love", null)).toBe(false);
    expect(passIconAllowed("zappix", "ultimate")).toBe(false);
    expect(isPassIcon("nope-hype")).toBe(false);
  });
  it("keeps old Club icon ids working as the Hype emote", () => {
    expect(isPassIcon("latch-holo-club")).toBe(true);
    expect(PASS_ICON_URLS["latch-holo-club"]).toBe("/site/img/pass/emotes/latch-holo-hype.svg");
  });
  it("always shows the still character: emotes are reactions now, not icons (Dec 1 2026)", () => {
    expect(shownIcon("mossbit-lol", null)).toBe("mossbit");
    expect(shownIcon("mossbit-legend", "pro")).toBe("mossbit");
    expect(shownIcon("mossbit-love", "plus")).toBe("mossbit");
    expect(shownIcon("mossbit-legend", "ultimate")).toBe("mossbit");
    expect(shownIcon("latch-holo-club", "ultimate")).toBe("latch-holo");
    expect(shownIcon("latch-gold-hype", null, () => false)).toBeNull();
    expect(shownIcon("blazebit", null)).toBe("blazebit");
    expect(shownIcon(null, "pro")).toBeNull();
  });
  it("builds the picker grouped by character with a frame for members", () => {
    const none = passPicker(null);
    expect(none.frame).toBeNull();
    expect(none.characters.every((c) => c.emotes.every((e) => !e.unlocked))).toBe(true);
    const pro = passPicker("pro");
    expect(pro.frame).toBe("/site/img/pass/frames/pro.svg");
    const z = pro.characters.find((c) => c.id === "zappix")!;
    expect(z.emotes.filter((e) => e.unlocked).map((e) => e.id)).toEqual(["zappix-hype", "zappix-love", "zappix-lol", "zappix-shock"]);
  });
  it("needs the character unlocked by level as well as the plan (Nov 30)", () => {
    expect(passIconLock("glitchog-hype", "ultimate", 9)).toEqual({ code: "level", minLevel: 10, character: "Glitchog" });
    expect(passIconLock("glitchog-hype", "ultimate", 10)).toBeNull();
    expect(passIconLock("glitchog-legend", "pro", 30)).toEqual({ code: "ultimate", minLevel: null });
    expect(passIconLock("latch-hype", "plus", 1)).toEqual({ code: "pro", minLevel: null });
    expect(passIconLock("nope-hype", "ultimate", 50)?.code).toBe("unknown");
    const ult9 = passPicker("ultimate", true, 9);
    const g = ult9.characters.find((c) => c.id === "glitchog")!;
    expect(g.levelUnlocked).toBe(false);
    expect(g.emotes.every((e) => e.planUnlocked && !e.unlocked)).toBe(true);
    expect(ult9.characters.find((c) => c.id === "zappix")!.emotes.every((e) => e.unlocked)).toBe(true);
  });
  it("merges URLs into a page icon map", () => {
    const html = withPassIconUrls(`<div data-icons='{"latch":"/a.svg"}'></div>`);
    const map = JSON.parse(/data-icons='([^']*)'/.exec(html)![1]);
    expect(map.latch).toBe("/a.svg");
    expect(map["wyrmware-shock"]).toBe("/site/img/pass/emotes/wyrmware-shock.svg");
  });
});

import { centralMonthStart, memberBuyback } from "./pass-perks.server";
describe("Pack Pass perks", () => {
  it("Ultimate sell-backs get +3% Cardbits, never above retail", () => {
    expect(memberBuyback(800, 0)).toBe(800);
    expect(memberBuyback(800, 0.03)).toBe(824);
    expect(memberBuyback(333, 0.03)).toBe(342);
    expect(memberBuyback(800, 0.03, 810)).toBe(810);
    expect(memberBuyback(null, 0.03)).toBeNull();
  });
  it("counts the monthly free shipment by Central-time calendar month", () => {
    expect(centralMonthStart(new Date("2026-12-01T05:59:00Z")).toISOString()).toBe("2026-11-01T05:00:00.000Z");
    expect(centralMonthStart(new Date("2026-12-01T06:01:00Z")).toISOString()).toBe("2026-12-01T06:00:00.000Z");
    expect(centralMonthStart(new Date("2026-04-01T05:01:00Z")).toISOString()).toBe("2026-04-01T05:00:00.000Z");
  });
});
