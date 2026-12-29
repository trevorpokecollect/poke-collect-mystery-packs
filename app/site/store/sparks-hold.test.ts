// The Sparks number in the header (Dec 29 2026, a collector in chat: "sparks balance seems stuck"). It waits while a just
// opened pack is face down, so it can't hint at the pull, and must catch up as soon as that pack is shown or left.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const src = readFileSync("public/site/js/cardbit-site-store.js", "utf8");
// CardbitSparks.sync() from the header script, on its own (the rest of that script needs a real page).
const nav = readFileSync("public/site/js/cardbit-site-appnav.js", "utf8");
const syncSrc = nav.slice(nav.indexOf("window.CardbitSparks = "), nav.indexOf("const PHONE = "));

/** The real store script in a small stand-in browser. draw() writes the header the way cardbit-storefront.js sparksPill() does. */
function browser(start: number) {
  const node = (): any => ({
    style: {}, dataset: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append() {}, prepend() {}, setAttribute() {}, getAttribute: () => null,
    addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], replaceWith() {}, remove() {}, closest: () => null, textContent: "",
  });
  const pill = node(), storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const location = { href: "https://cardbit.com/packs", origin: "https://cardbit.com", pathname: "/packs", search: "" };
  let reply: unknown = null, real = start, n = 0, crossing: (() => Promise<unknown>) | null = null;
  const timers: { f: () => unknown; ms: number }[] = [];
  const w: any = {
    document: Object.assign(node(), { createElement: node, createTextNode: node, body: node(), head: node(), documentElement: node(), readyState: "complete", cookie: "", getElementById: () => null, querySelectorAll: (q: string) => (q.includes("data-sparks-balance") ? [pill] : []) }),
    localStorage: storage, sessionStorage: storage, location, navigator: {}, matchMedia: () => ({ matches: true, addEventListener() {} }), addEventListener() {}, dispatchEvent() {},
    CustomEvent: class {}, URL, URLSearchParams, setTimeout: (f: () => unknown, ms: number) => timers.push({ f, ms }), clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame() {}, performance, crypto, console,
    Headers, Request, Response, AbortController, CSS: { escape: (x: string) => x }, fetch: async (url: string) => {
      const body = JSON.stringify(String(url).includes("lite=1") ? { account: { id: "c", sparks: real } } : reply);
      if (String(url).includes("lite=1") && crossing) { const run = crossing; crossing = null; await run(); }
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    },
  };
  w.window = w.self = w.globalThis = w;
  vm.createContext(w);
  vm.runInContext(src, w);
  vm.runInContext(syncSrc, w);
  const state = () => ({ site: true, packs: [], singles: [], openings: [], binder: [], account: { id: "c", bits: 1, sparks: real, level: { level: 33, levelXp: 1, nextLevelXp: 9 } } });
  const draw = () => { pill.textContent = w.CardbitRevealRewards.shownSparks(real).toLocaleString("en-US"); };
  const go = (path: string) => { location.pathname = path; draw(); };
  /** Runs what CardbitSparks.sync() put on the clock (waits of `ms` or less). */
  const tick = async (ms = 0) => { for (const t of timers.splice(0).filter((x) => (x.ms || 0) <= ms)) await t.f(); };
  return {
    go, tick,
    earn: (sparks: number) => { real += sparks; },
    sync: async () => { timers.length = 0; w.CardbitSparks.sync(); await tick(); },
    during: (f: () => Promise<unknown>) => { crossing = f; },
    real: () => real.toLocaleString("en-US"),
    header: () => pill.textContent,
    load: async () => { reply = state(); await w.CardbitStore.state(); draw(); },
    /** One purchase: a gain per pack. Goes to the opening, like the shop does. */
    open: async (...gains: number[]) => {
      const packs = gains.map((sparks) => ({ openingId: "o" + ++n, rewards: { xp: 10, sparks } }));
      real += gains.reduce((a, b) => a + b, 0);
      reply = { ...(gains.length > 1 ? { openings: packs } : packs[0]), state: state() };
      await w.CardbitStore.action({ action: gains.length > 1 ? "open-many" : "open", id: "p", requestId: "r" + n });
      draw();
      go(gains.length > 1 ? "/rip/" + packs.map((p) => p.openingId).join(".") + "/1" : "/openings/" + packs[0].openingId + "/reveal");
      return packs.map((p) => ({ id: p.openingId, rewards: p.rewards }));
    },
    show: (o: unknown) => { w.CardbitRevealRewards.node(o); },
    release: () => { w.CardbitRevealRewards.release(); },
  };
}

describe("header Sparks around an opening", () => {
  let b: ReturnType<typeof browser>;
  beforeEach(async () => { b = browser(20_549); await b.load(); });

  it("waits while the pack is face down, then adds the Sparks", async () => {
    const [o] = await b.open(14);
    expect(b.header()).toBe("20,549");
    b.show(o);
    expect(b.header()).toBe("20,563");
  });

  it("catches up when the collector leaves a pack early", async () => {
    await b.open(14);
    b.go("/packs");
    expect(b.header()).toBe(b.real());
  });

  it("isn't one pack behind after an earlier pack was left early", async () => {
    await b.open(5);
    const [second] = await b.open(14); // Open Another, straight from the first opening
    expect(b.header()).toBe("20,554");
    b.show(second);
    expect(b.header()).toBe("20,568");
    const [third] = await b.open(8);
    expect(b.header()).toBe("20,568");
    b.show(third);
    expect(b.header()).toBe("20,576");
  });

  it("several packs at once wait for the last one, also over a visit to a card page", async () => {
    const [one, two, three] = await b.open(5, 0, 8);
    b.show(one);
    b.go("/binder/copy1");
    b.go("/rip/o1.o2.o3/2");
    b.show(two);
    expect(b.header()).toBe("20,549");
    b.show(three);
    expect(b.header()).toBe("20,562");
  });

  it("Skip All shows the full balance", async () => {
    await b.open(5, 8);
    b.release();
    expect(b.header()).toBe("20,562");
  });

  it("leaving several packs halfway catches up too", async () => {
    const [one] = await b.open(5, 8);
    b.show(one);
    b.go("/rewards");
    expect(b.header()).toBe("20,562");
  });
});

describe("header Sparks in real time (Trevor, Dec 29 2026)", () => {
  let b: ReturnType<typeof browser>;
  beforeEach(async () => { b = browser(1_000); await b.load(); });

  it("a claim shows straight away and stays on the next page", async () => {
    b.earn(150);
    await b.sync();
    expect(b.header()).toBe("1,150");
    b.go("/vault");
    expect(b.header()).toBe("1,150");
  });

  it("spending shows straight away", async () => {
    b.earn(-500);
    await b.sync();
    expect(b.header()).toBe("500");
  });

  it("never hints at a pack that is still face down", async () => {
    const [o] = await b.open(14);
    await b.tick(2000); // the purchase is over
    b.earn(25);
    await b.sync();
    expect(b.header()).toBe("1,000");
    b.show(o);
    expect(b.header()).toBe("1,039");
  });

  it("an answer from before a purchase can't put an old number back", async () => {
    b.during(async () => { const [o] = await b.open(14); b.show(o); });
    await b.sync();
    expect(b.header()).toBe("1,014");
  });

  it("everything that changes Sparks without a page load asks for the new number", () => {
    for (const f of ["js/cardbit-site-missions.js", "js/cardbit-site-unlocks.js", "js/cardbit-site-unlocked.js", "js/cardbit-site-bitbots.js", "js/cardbit-site-binder-kit.js", "js/cardbit-site-pass.js", "js/cardbit-site-play.js", "assets/cardbit-share-pull.js"])
      expect(readFileSync("public/site/" + f, "utf8"), f).toMatch(/CardbitSparks\?\.sync\(\)/);
  });
});
