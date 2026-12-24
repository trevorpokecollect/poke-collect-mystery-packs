import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { levelUnlocks } from "./unlocks.server";
import { appNavTags } from "../shell.server";

describe("reward unlock toasts (Dec 4 2026)", () => {
  it("lists what each level unlocks", () => {
    const u = levelUnlocks();
    expect(u[1]).toBeUndefined();
    expect(u[5]).toEqual(expect.arrayContaining(["Ember Spin (Daily Spin)", "Collector Rank", "Hmm Emote", "Streak Saver"]));
    expect(u[10]).toEqual(expect.arrayContaining(["Frost Spin (Daily Spin)", "LOL Emote"]));
  });
  it("loads on every page with the site header, versioned", () => {
    expect(appNavTags()).toMatch(/cardbit-site-unlocks\.js\?v=[0-9a-f]+/);
    expect(appNavTags()).toMatch(/cardbit-site-unlocks\.css\?v=[0-9a-f]+/);
  });
  it("only fires after real rips, never Demo Openings or mid-run packs", () => {
    const decode = readFileSync("public/site/js/cardbit-site-decode.js", "utf8");
    // quiet = Demo Opening (sample) or a replay: neither fires unlock toasts.
    expect(decode).toContain("const quiet = sample || !!replay;");
    expect(decode).toContain("if (!quiet && !seqMore) { try { window.dispatchEvent(new CustomEvent('cardbit:opening-done'))");
    const js = readFileSync("public/site/js/cardbit-site-unlocks.js", "utf8");
    expect(js).toContain("if (!last) return; // first visit on this browser: silent baseline");
    expect(js).not.toMatch(/innerHTML\s*=\s*[^;]*\b(m|e|t)\.(title|name|badge)\b(?![^;]*esc)/);
  });
});

describe("no toast names a card before its pack is opened (Dec 24 2026)", () => {
  const src = (n: string) => readFileSync(`public/site/js/cardbit-site-${n}.js`, "utf8");
  /** The real script in a small stand-in browser. `on` = what is on the page; `seen` = a check got as far as the toasts. */
  function browser(view: Record<string, unknown>, path = "/packs/pixel", dataset: Record<string, string> = {}) {
    const on = new Set<string>(), store = new Map<string, string>(), timers: { f: () => void; ms: number }[] = [];
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const listeners: Record<string, () => void> = {};
    let fetches = 0, duringFetch = () => {};
    const window: { addEventListener: unknown; CardbitUnlocks?: { check: (reason: string) => Promise<void>; ripping: () => boolean }; CardbitRevealRewards?: unknown } = { addEventListener: (n: string, f: () => void) => { listeners[n] = f; } };
    vm.runInNewContext(src("unlocks"), {
      window, location: { pathname: path }, localStorage: storage, sessionStorage: storage, clearTimeout: () => {},
      setTimeout: (f: () => void, ms: number) => timers.push({ f, ms }),
      document: { readyState: "complete", addEventListener: () => {}, documentElement: { dataset }, querySelector: (q: string) => (q.split(",").some((s) => on.has(s.trim())) ? {} : null) },
      fetch: async () => { fetches++; duringFetch(); return { ok: true, status: 200, json: async () => view }; },
    });
    return { on, store, timers, listeners, window, fetches: () => fetches, during: (f: () => void) => { duringFetch = f; }, check: () => window.CardbitUnlocks!.check("page"), seen: () => store.has("cbu:me") };
  }
  const view = (opened: { id: string; holdMs: number }[] = []) => ({ key: "me", ready: [], level: 3, levelUnlocks: {}, dex: { count: 1, size: 1025, recent: [] }, opened });

  it("a page-load check at the moment of the buy waits for the results", async () => {
    const b = browser(view([{ id: "o1", holdMs: 890_000 }]));
    await b.check();
    expect([b.fetches(), b.seen(), b.timers.at(-1)!.ms]).toEqual([1, false, 890_000]); // nothing shown or marked as seen; looks again when the hold ends
    b.store.set("cbu-shown", JSON.stringify(["o1"])); // its results came up (cardbit-site-store.js)
    await b.check();
    expect(b.seen()).toBe(true);
  });
  it("a pack left halfway through a run, or opened on another device, holds too", async () => {
    const b = browser(view([{ id: "o2", holdMs: 5000 }, { id: "o1", holdMs: 4000 }]));
    b.store.set("cbu-shown", JSON.stringify(["o1"]));
    await b.check();
    expect([b.seen(), b.timers.at(-1)!.ms]).toEqual([false, 5000]);
  });
  it("waits while the page still has cards to show, before and after asking the server", async () => {
    for (const s of [".cbd", ".cb-gbx", ".cbd-more", "[data-theater]:empty", "dialog.cbws[open]", ".is-spinning"]) {
      const b = browser(view());
      b.on.add(s); await b.check();
      expect([s, b.fetches(), b.seen(), b.window.CardbitUnlocks!.ripping()]).toEqual([s, 0, false, true]);
      const late = browser(view()); // the opening starts while the request is on its way
      late.during(() => late.on.add(s)); await late.check();
      expect([s, late.fetches(), late.seen(), late.timers.at(-1)!.ms]).toEqual([s, 1, false, 2000]);
    }
    const buy = browser(view());
    buy.window.CardbitRevealRewards = { buying: () => true }; await buy.check();
    expect(buy.fetches()).toBe(0);
    const refresh = browser(view(), "/openings/o1/reveal");
    refresh.on.add(".cb-loading");
    expect(refresh.window.CardbitUnlocks!.ripping()).toBe(true);
  });
  it("shows them on the results, except between packs of a back-to-back run", async () => {
    const b = browser(view());
    b.on.add(".cbd").add(".cbd-summary.on").add(".cbd-more");
    expect(b.window.CardbitUnlocks!.ripping()).toBe(true);
    b.on.delete(".cbd-more");
    await b.check();
    expect([b.window.CardbitUnlocks!.ripping(), b.seen()]).toEqual([false, true]);
  });
  it("the free pack still keeps its results and the tour clear", async () => {
    for (const s of [".cbd-first", "dialog.cbt[open]"]) {
      const b = browser(view(), "/openings/o1/reveal", { fv: "1" });
      b.on.add(".cbd").add(".cbd-summary.on").add(s); await b.check();
      expect([s, b.fetches(), b.window.CardbitUnlocks!.ripping()]).toEqual([s, 0, false]);
    }
  });
  it("the other announcements wait with them", () => {
    expect(src("decode")).toContain("(seqMore ? ' cbd-more' : '')");
    expect(src("multi")).toContain("CardbitRevealRewards?.release?.(list.filter(o => !o.sealed).map(o => o.id))");
    expect(src("store")).toMatch(/node\(opening\) \{\s+if \(opening\) markShown\(\[opening\.id\]\);/);
    expect(src("spin").match(/classList\.remove\('is-spinning'\)/g)).toHaveLength(2); // a failed spin and a landed one
    for (const n of ["mythic-alert", "chat"]) expect(src(n)).toContain("CardbitUnlocks?.ripping?.()");
  });
});
