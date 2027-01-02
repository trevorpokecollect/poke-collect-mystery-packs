import { afterEach, describe, expect, it, vi } from "vitest";

// Official Rules C4 is read from the live prize table; this suite has no database, so use the default table.
vi.mock("./rewards/spin-rules.server", async (orig) => {
  const real = await orig<typeof import("./rewards/spin-rules.server")>();
  const { DEFAULT_SPIN_TABLE } = await import("../lib/cardbit-spinner");
  return { ...real, siteSpinRulesHtml: async () => real.spinRulesHtml(DEFAULT_SPIN_TABLE, null) };
});
import { existsSync, readFileSync } from "node:fs";
import { loader as splat } from "../routes/$";
import { loader as policies } from "../routes/policies";
import { loader as rules } from "../routes/official-rules";
import { storefrontShell } from "./shell.server";
import { rewardsPage } from "./pages.server";
import manifest from "./assets-manifest.json";

const args = (path: string) =>
  ({ request: new Request(`http://site.test/${path}`), params: { "*": path }, context: {} }) as never;

afterEach(() => { delete process.env.CARDBIT_SITE; });

describe("Cardbit site pages", () => {
  it("load the phone tab bar (Pack Pass in the header) on storefront pages, and show prices without the word", () => {
    const html = storefrontShell();
    expect(html).toMatch(/cardbit-site-appnav\.js\?v=/);
    expect(html).toMatch(/cardbit-site-appnav\.css\?v=/);
    const nav = readFileSync(new URL("../../public/site/js/cardbit-site-appnav.js", import.meta.url), "utf8");
    for (const href of ["/packs", "/pokedex", "/trade", "/account", "/rewards", "/pass"]) expect(nav).toContain(`href: '${href}'`);
    expect(nav).not.toContain("href: '/chase'"); // Chase moved to My Account (Trevor, Dec 3 2026)
    const values = readFileSync(new URL("../../public/site/assets/cardbit-value-view.js", import.meta.url), "utf8");
    expect(values).toContain("unit.textContent=' Cardbits'"); // screen readers still hear the unit
  });

  it("stay off unless CARDBIT_SITE=on", async () => {
    expect((await splat(args("packs/mystery")) as Response).status).toBe(404);
    expect((await policies() as Response).status).toBe(404);
  });

  it("serve the storefront shell for known pages and 404 for unknown ones", async () => {
    process.env.CARDBIT_SITE = "on";
    const page = (await splat(args("vault"))) as Response;
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('id="cardbit-store"');
    expect((await splat(args("nope")) as Response).status).toBe(404);
    expect((await policies() as Response).status).toBe(200);
    const page2 = (await rules()) as Response;
    expect(page2.status).toBe(200);
    const rulesHtml = await page2.text();
    expect(rulesHtml).not.toMatch(/Counsel|NOT IN EFFECT/);
    expect(rulesHtml).toContain("<td>Prism</td>\n<td>22.0%</td>"); // C4 prize table filled in
    expect(rulesHtml).not.toContain("<!--spin-prizes-->");
    // Rules page wears the site header and footer, and uses the support address.
    expect(rulesHtml).toContain('class="cb-nav"');
    expect(rulesHtml).toContain('class="cb-footer"');
    expect(rulesHtml).not.toContain("hello@cardbit.com");
    // Welcome Rewards + Daily Giveaway are wired to the site APIs.
    const home = await (await splat(args("")) as Response).text();
    expect(home).toContain('data-endpoint="/api/giveaway"');
    expect(home).toContain('data-cardbit-welcome data-endpoint="/api/welcome"');
    expect(home).not.toContain("cbg-referral");
    // Live Pulls presentation layer (flip-in, tier glows, Big Hit spotlight, Latest Hit).
    expect(home).toMatch(/<script src="\/site\/js\/cardbit-site-live-pulls\.js\?v=\w+" data-back="\/site\/fast\/card-back-en\.webp\?v=\w+" defer>/);
    // The page's stylesheets come as one bundle (Dec 14 2026).
    const styles = /cb-bundle\.css\?f=([^"&]+)&amp;v=\w+"/.exec(home)?.[1].split(",");
    expect(styles).toContain("css/cardbit-site-live-pulls");
    expect(home).toMatch(/<script src="\/site\/js\/cardbit-site-decode\.js\?v=\w+" data-bits="[^"]*cardbit-bits-card-emblem[^"]*" data-music="(\/site\/audio\/opening\/[a-z-]+\.mp3\?v=\w+ ?){12}" defer>/);
    expect(home).toMatch(/<script src="\/site\/js\/cardbit-site-upright\.js\?v=\w+" defer>/);
    expect(styles).toContain("css/cardbit-site-decode");
    expect(home.indexOf("cardbit-opening.js")).toBeLessThan(home.indexOf("cardbit-site-decode.js"));
    // GPU stage graphics load before the decode stage, which picks them up at mount.
    expect(home).toMatch(/<script src="\/site\/js\/cardbit-site-stage\.js\?v=\w+" defer>/);
    expect(home.indexOf("cardbit-site-stage.js")).toBeLessThan(home.indexOf("cardbit-site-decode.js"));
    for (const path of ["open/cobalt", "welcome"]) expect((await splat(args(path)) as Response).status).toBe(200);
  });

  it("references only assets that exist, and never the Shopify-only stores", () => {
    const html = storefrontShell();
    for (const [, name] of html.matchAll(/\/site\/assets\/([^"?]+)/g)) {
      if (name !== "cb-bundle.css") expect(Object.keys(manifest)).toContain(name); // joined by scripts/site/serve.mjs from the files below
    }
    const bundled = [...html.matchAll(/cb-bundle\.css\?f=([^"&]+)/g)].flatMap((m) => m[1].split(","));
    expect(bundled.length).toBeGreaterThan(10);
    for (const file of bundled) expect(existsSync(`public/site/${file}.css`), file).toBe(true);
    expect(html).not.toMatch(/store-adapter|demo-shopper|cardbit-wallet\.js|stock-catalog|cdn\.shopify/);
    expect(html).toContain('<template id="cb-portable-how">');
    expect(html).not.toMatch(/pullFeed|data-pull-ticker/);
  });

  it("shows a Provably Fair badge on pack pages that links to that pack's proof", () => {
    const sf = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    expect(sf).toContain("site() && !walkthrough ? fairBadge(pack) : ''");
    expect(sf).toContain("/verified-shuffle?pack=' + enc(pack.id) + '#pack-proof");
    const patch = JSON.parse(readFileSync(new URL("../../scripts/site/patches/provably-fair.json", import.meta.url), "utf8"));
    for (const [, to] of patch["cardbit-storefront.js"]) expect(sf).toContain(to);
    expect(readFileSync(new URL("../../public/site/css/cardbit-site.css", import.meta.url), "utf8")).toContain(".cb-fair-badge");
  });

  it("keeps the pack page's player card (.cbpp) to itself, so no full-screen window can take over its styles (Dec 30 2026)", () => {
    // The Party Poppers window first used .cbpp too: position:fixed covered every pack page for a few minutes.
    const css = readFileSync(new URL("../../public/site/css/cardbit-site.css", import.meta.url), "utf8");
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]*\.cbpp\b[^{}]*\{[^}]*\}/g) ?? [];
    expect(rules.length).toBeGreaterThan(20);
    for (const rule of rules) { expect(rule.trim()).toMatch(/^#cardbit-store /); expect(rule).not.toContain("position:fixed"); }
    expect(readFileSync(new URL("../../public/site/js/cardbit-site-party.js", import.meta.url), "utf8")).not.toContain("cbpp");
  });

  it("shows the Aura Seeker spotlight note on the pack with the best odds for the set", () => {
    const sf = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    // On the shelf tile, and on the pack page (never the walkthrough).
    expect(sf).toContain("countChip(pack)+/* SITE */spotlightNote(pack,true)+");
    expect(sf).toMatch(/!walkthrough \? [^:]*spotlightNote\(pack\) : ''/);
    expect(sf).toContain("if (!best || best.id !== pack.id || best.share < SPOTLIGHT_MIN) return null;");
    expect(sf).toContain("const SPOTLIGHT_SET = 'Aura Seeker', SPOTLIGHT_MIN = 0.15;");
    expect(readFileSync(new URL("../../public/site/assets/cardbit-polish.css", import.meta.url), "utf8")).toContain(".cb-spotlight");
  });

  it("keeps the site patches in the vendored storefront", () => {
    const js = readFileSync("public/site/assets/cardbit-storefront.js", "utf8");
    expect(js).toContain("/* SITE */ const site =");
    expect(js).toContain("window.CardbitSite.topupURL(amount)");
    expect(js).not.toContain("/apps/packs/api/pool");
    expect(js).toContain("navigate('ship-together/select/'+enc(id))");
    // Audit fixes: no "Back Unverified" wording, 0 wallet when signed out, eager first grid rows.
    expect(js).toContain("(site() ? '' : '<small>'");
    expect(js).toContain("site() && state && !account() ? 0");
    expect(js).toContain("site() && index<15");
    const how = readFileSync("public/site/assets/cardbit-how-it-works.js", "utf8");
    expect(how).toContain("/* SITE */ const sweep");
    const tools = readFileSync("public/site/assets/cardbit-collector-tools.js", "utf8");
    expect(tools).toContain("art(c,/* SITE */ index<15)");
    // Ship Together sends a real address and pays the fee in Cardbits; excluded states can't be picked.
    expect(tools).toContain("action:'ship-group',copyIds:item.copyIds,address:item.address,method:'CARDBITS'");
    expect(tools).toContain("const EXCLUDED = ['HI','ID','NV','UT','WA'];");
    expect(tools).toContain("SHIP_FEE_BITS = 600, FREE_CARDS = 30, FREE_VALUE = 10000");
    expect(tools).toContain("const freeShip = (n, v) => n >= FREE_CARDS || v >= FREE_VALUE;");
    // Live Pulls card feed on home (no text ticker), plain footer Policies link.
    expect(js).toContain("window.CardbitSite.api('recent?limit=12&hits=1')");
    // Top Chases on top, Live Pulls under the packs (Trevor, Dec 5 2026).
    expect(js).toContain("(site() ? promoStrip() : '')");
    expect(js).toContain("tileBuy(pack,price)");
    expect(js).toContain("shelf+'</section>'+(site() ? pullFeed() : '')");
    expect(js).toContain("(site() ? '' : '<div class=\"cbf-ticker\"");
    expect(js).toContain("Policies</a>' : policyLink('Policies'))");
    // Holo follows the pack image; hero conveyor spacing, desktop column and Ship Home fixes.
    expect(readFileSync("public/site/assets/cardbit-flair.js", "utf8")).toContain("fitHolo(img, holo)");
    const hero = readFileSync("public/site/assets/cardbit-hero-scenes.js", "utf8");
    expect(hero).toContain("colL, colR");
    // Hero v2: real pulls at real tiers, one card through How It Works, art loads only when a slide is shown.
    expect(hero).toContain("card-gold-charizard-ex-151-199.webp', tier: 4");
    expect(hero).toContain("HOW_CARD = 'card-mystery-nidoking-151-174.webp', HOW_TIER = 2, HOW_SELL = 1384");
    expect(hero).toContain("if (!ready) { want = true; load(); return; }");
    // A banner that loaded out of sight plays from its first frame when it comes into view (Dec 24 2026, "the banner was frozen").
    expect(hero).toMatch(/if \(stilled\) \{ stilled = false; scene\.reset\(\); T = 0; first = true; \}\s+running = true;/);
    expect(hero).not.toMatch(/coinSprite|GOLD, \.13/);
    expect(js).toContain("if (elapsed >= dur) show(index + 1);");
    expect(js).toContain('<span class="cbh-bits">');
    // Round 2: no pack tile tags, Vault market data from /api/portfolio, copy matches the free-shipping rule.
    expect(js).toContain("(site() ? '' : categoryTags(pack.id,true))");
    // Nov 30 2026: no per-card TCGplayer market on Vault tiles or the Vault copy page (only the Vault total).
    expect(readFileSync("public/site/assets/cardbit-collector-pages.js", "utf8")).not.toContain("TCGplayer Market");
    expect(js).not.toContain("['TCGplayer Market'");
    for (const f of ["how-it-works.html", "policies.html"]) expect(readFileSync("app/site/partials/" + f, "utf8")).not.toMatch(/more than 30 cards|over 30 cards/i);
  });
});

describe("link previews and reveal rewards", () => {
  it("puts a 1200x630 Open Graph and X card banner on every storefront page", () => {
    const html = storefrontShell({ title: "cardbit · Digital Packs, Real Cards" });
    expect(html).toContain('<meta property="og:image" content="https://cardbit.com/site/share/cardbit-share.png">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('<meta property="og:url" content="https://cardbit.com/">');
    for (const f of ["cardbit-share.png", "cardbit-share-cobalt.png", "cardbit-share-prism.png", "cardbit-share-gold.png", "cardbit-share-ember.png", "cardbit-share-amethyst.png"])
      expect(readFileSync(new URL("../../public/site/share/" + f, import.meta.url)).subarray(1, 4).toString()).toBe("PNG");
  });
  it("gives each pack its own preview", async () => {
    const { shareFor } = await import("./share.server");
    // Jan 2 2027: Pixel, Crown and Sapphire went on sale without their picture, so shared links showed none.
    const { LIST_PACK_NAMES } = await import("./store/pick-list");
    for (const id of [...Object.keys(LIST_PACK_NAMES), "grail", "vintage"])
      expect(readFileSync(new URL(`../../public/site/share/cardbit-share-${id}.png`, import.meta.url)).subarray(1, 4).toString()).toBe("PNG");
    expect(shareFor("packs/cobalt", "x")).toMatchObject({ title: "Mystery Edition Pack · cardbit", image: "cardbit-share-cobalt.png", path: "/packs/cobalt" });
    expect(shareFor("packs/japanese-edition", "x")).toMatchObject({ image: "cardbit-share-ember.png" });
    expect(shareFor("shop", "Shop Singles · cardbit")).toMatchObject({ title: "Shop Singles · cardbit", image: "cardbit-share.png" });
  });
  it("shows XP and Sparks on the reveal, the Sparks pill, and modern backs for Japanese cards", () => {
    const opening = readFileSync(new URL("../../public/site/assets/cardbit-opening.js", import.meta.url), "utf8");
    const store = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    const media = readFileSync(new URL("../../public/site/assets/cardbit-card-media.js", import.meta.url), "utf8");
    expect(opening).toContain("options.onSpread");
    expect(store).toContain("window.CardbitRevealRewards?.node(o)");
    expect(store).toContain("sparksPill()");
    expect(media).toContain("if (root.CardbitStore?.site) return backs['ja-modern'];");
    expect(store).toContain("https://discord.gg/F9Z6jbgj4Y");
  });
  it("Daily Spins: themed GPU stage per spin, reel lands on the stored result, skip and reduced motion", () => {
    const fx = readFileSync(new URL("../../public/site/assets/cardbit-spin-fx.js", import.meta.url), "utf8");
    const rewards = readFileSync(new URL("../../public/site/assets/cardbit-rewards.js", import.meta.url), "utf8");
    for (const id of ["basic", "bronze", "silver", "gold", "cobalt", "holo"]) expect(fx).toContain(id + ":");
    expect(fx).toContain("window.CardbitSpinFx");
    expect(rewards).toContain("r.items[r.win] = prize;");
    expect(rewards).toContain("if (reduce || r.skipped) { r.phase = 'land';");
    expect(rewards).toContain("if (tier.result) showResult(resultPrize(tier.result), true);");
    // SITE_SPIN_V2=off keeps the previous scene available
    const prev = process.env.SITE_SPIN_V2; process.env.SITE_SPIN_V2 = "off";
    try { expect(rewardsPage({ name: "T", email: "t@example.com" })).toContain("cardbit-spin-fx.js"); } finally { if (prev === undefined) delete process.env.SITE_SPIN_V2; else process.env.SITE_SPIN_V2 = prev; }
  });
  it("Daily Spin v2 (Dec 7 2026): new reel + stage + sound kit, lands only on the stored result", () => {
    const html = rewardsPage({ name: "T", email: "t@example.com" });
    expect(html).toContain("/site/js/cardbit-site-spin.js?v=");
    expect(html).toContain("/site/js/cardbit-site-stage.js?v=");
    expect(html).not.toContain("cardbit-spin-fx.js");
    expect(html.indexOf("cardbit-site-spin.js")).toBeLessThan(html.indexOf("cardbit-rewards.js"));
    const spin = readFileSync(new URL("../../public/site/js/cardbit-site-spin.js", import.meta.url), "utf8");
    expect(spin).toContain("window.CardbitSpin");
    expect(spin).toContain("const prize = c.resultPrize(data.result);"); // the reel shows the server's stored result only
    expect(spin).toContain("if (tier.result) { const p = c.resultPrize(tier.result); stage.showSaved(p);"); // View Spin: no new award
    expect(spin).toContain("if (!tier || tier.result || spinning || c.busy()) return;");
    expect(spin).toContain("reducedMotion()");
    expect(spin).toContain("const SPIN_BASE_GAIN = .38;"); // Dec 8 2026: spin sounds about 8 dB quieter
    expect(spin).toContain("master.connect(comp).connect(out).connect(ac.destination);"); // cut applied after the compressor
    expect(spin).toContain("localStorage.getItem('cardbit.volume.v1')"); // follows the opening Volume slider
    for (const n of ["tick", "air", "riser", "land", "win", "win-card"]) expect(existsSync(new URL(`../../public/site/audio/spin/${n}.mp3`, import.meta.url))).toBe(true);
    const rewards = readFileSync(new URL("../../public/site/assets/cardbit-rewards.js", import.meta.url), "utf8");
    expect(rewards).toContain("if (window.CardbitSpin?.modal) { spin2 = spin2 || window.CardbitSpin.modal(spin2Ctx()); spin2.open(id); return; }");
  });
  it("Free Pack spinner (Dec 7 2026): Nebula sky, Daily Spin sound kit, hit on stop; server still picks the pack", () => {
    const multi = readFileSync(new URL("../../public/site/js/cardbit-site-multi.js", import.meta.url), "utf8");
    expect(multi).toContain("document.currentScript?.dataset?.spin");
    expect(multi).toContain("window.CardbitStage.backdrop(g, now,");
    expect(multi).toContain("d._audio?.riserEndIn(T / 1000)");
    expect(multi).toContain("result = await window.CardbitStore.action(body)"); // the reel only lands on the server's pick
    expect(multi).toContain("if (d._bgRaf) cancelAnimationFrame(d._bgRaf)");
  });
  it("a Free Pack found in a back-to-back run joins it as the next pack, so the rest still play (Dec 21 2026)", async () => {
    const multi = readFileSync(new URL("../../public/site/js/cardbit-site-multi.js", import.meta.url), "utf8");
    const src = multi.slice(multi.indexOf("  function parseIds(raw) {"), multi.indexOf("  // Refreshing /rip/ can draw"));
    const join = new Function("MAX", src + "; return withFreePack;")(10) as (path: string, id: string) => string | null;
    expect(join("/rip/a.b.c.d/2", "free")).toBe("rip/a.b.free.c.d/3");
    expect(join("/rip/a.b.c", "free")).toBe("rip/a.free.b.c/2"); // no step = pack 1
    expect(join("/rip/a.b.c/3", "free")).toBe("rip/a.b.c.free/4"); // last pack
    expect(join("/rip/a.b.c/summary", "free")).toBe("rip/a.b.c.free/4");
    expect(join("/rip/a.b.c/2/", "free")).toBe("rip/a.b.free.c/3");
    expect(join("/rip/" + "abcdefghij".split("").join(".") + "/10", "free")).toBe("rip/a.b.c.d.e.f.g.h.i.j.free/11"); // a full order has room
    expect(join("/rip/a.b/1", "a")).toBeNull(); // never twice
    expect(join("/openings/a/reveal", "free")).toBeNull(); // a single opening keeps its own page
    expect(join("/packs", "free")).toBeNull();
    expect(multi).toContain("d._done = withFreePack(location.pathname, result.openingId) || ");
  });

  it("refreshing a back-to-back opening keeps the page instead of Page Not Found", async () => {
    process.env.CARDBIT_SITE = "on";
    const r = (await splat({ request: new Request("https://cardbit.com/rip/a.b.c/2"), params: { "*": "rip/a.b.c/2" } } as never)) as Response;
    expect(r.status).toBe(200);
    expect(await r.text()).not.toContain('data-not-found="1"');
  });

  it("round 5: Live Pulls title, streak copy, icon-save flash, live level badge, player card, photo fallback, launcher image", () => {
    const store = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    expect(store).toContain("site() ? 'Live Pulls' : 'Just Pulled'");
    expect(store.match(/window\.CardbitPlayerPanel\.html\(pack\)/g)).toHaveLength(2);
    const rewards = readFileSync(new URL("../../public/site/assets/cardbit-rewards.js", import.meta.url), "utf8");
    expect(rewards).toContain("Each Day in a Row Makes Card Prizes on Your Daily Spins");
    expect(rewards).toContain("savedFlash(");
    expect(readFileSync(new URL("../../public/site/assets/cardbit-rewards-nav.js", import.meta.url), "utf8")).toContain("window.CardbitRewardsNav");
    const pulls = readFileSync(new URL("../../scripts/site/patches/live-pulls.js", import.meta.url), "utf8");
    expect(pulls).toContain("feedEligible({id:p.packId},{tier:p.tier})");
    const site = readFileSync(new URL("../../public/site/js/cardbit-site-store.js", import.meta.url), "utf8");
    expect(site).toContain("tcgplayer-cdn.tcgplayer.com/product/");
    expect(site).toContain("Photo Coming Soon");
    expect(site).toContain("window.CardbitPlayerPanel");
    const play = readFileSync(new URL("../../public/site/js/cardbit-site-play.js", import.meta.url), "utf8");
    expect(play).toContain("asset('icon-latch.webp')");
    expect(play).not.toContain("'cardbit-brand-emblem.png'");
  });

  it("Daily Rewards launcher: home page only, tier spin tiles, rules line, reduced motion", () => {
    const play = readFileSync(new URL("../../public/site/js/cardbit-site-play.js", import.meta.url), "utf8");
    const css = readFileSync(new URL("../../public/site/css/cardbit-site-play.css", import.meta.url), "utf8");
    expect(play).toContain("const onHome = () => location.pathname === '/'");
    expect(play).toContain("if (!rw || !onHome())");
    expect(play).toContain("asset('spin-' + id + '.svg')");
    expect(play).toContain("No purchase necessary \\u00b7 <a href=\"/official-rules\">Official Rules</a>");
    for (const tier of ["bronze", "silver", "gold", "cobalt", "holo"]) expect(css).toContain(`.cb-lr-tile.tier-${tier}`);
    expect(css).toMatch(/prefers-reduced-motion:reduce\)\{\.cb-launch \*/);
  });
});
