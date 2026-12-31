/**
 * BitBots collection page (cardbit.com/bitbots, Trevor Dec 12 2026: "a page dedicated to BitBots and how to collect
 * them that's easier to understand"). Every BitBot from app/lib/cardbit-levels.ts ICONS, grouped on three shelves:
 * Level BitBots (by level), Mission BitBots (claim the mission, keep for good) and Pack Pass BitBots (while the plan is
 * active). The page draws every BitBot on the server (works signed out, no layout jump); cardbit-site-bitbots.js then
 * reads /api/rewards + /api/missions to mark what the member owns, their progress and the equipped one.
 * Equip and idle style use the same POST /api/rewards {action:"avatar"} as the Rewards page; a finished mission is
 * claimed with POST /api/missions {action:"claim"}. No new server rules: unlocks are still judged by iconUnlocked().
 */
import { IDLE_STYLES, LEVEL_XP, MAX_LEVEL, iconFile, levelCap, visibleIcons, type Icon } from "../../lib/cardbit-levels";

export type Shelf = "level" | "mission" | "pass";
export const SHELVES: { id: Shelf; title: string; blurb: string }[] = [
  { id: "level", title: "Level BitBots", blurb: "Six are free from day one. Then a new BitBot joins every 5 levels, all the way to Mythic Latch at Level 50." },
  { id: "mission", title: "Mission BitBots", blurb: "Finish the mission, claim it on Rewards, and the BitBot is yours to keep for good." },
  { id: "pass", title: "Pack Pass BitBots", blurb: "One exclusive BitBot per plan. Higher plans include the lower plans' BitBots. Usable while your plan is active." },
];
/** With Levels 51 to 100 open, the level shelf runs to Level 100. */
const blurbOf = (s: (typeof SHELVES)[number], cap: number) => (s.id === "level" && cap >= MAX_LEVEL ? s.blurb.replace("Mythic Latch at Level 50", "Cosmonarch at Level 100") : s.blurb);
export const shelfOf = (i: Icon): Shelf => (i.pass ? "pass" : i.mission ? "mission" : "level");
const PASS_NAME: Record<string, string> = { plus: "Plus", pro: "Pro", ultimate: "Ultimate" };

/** How to get a BitBot, in Title Case, for the tile and the detail window. */
export function howToGet(i: Icon): string {
  if (i.how) return i.how;
  if (i.mission === "winter-full-tree-2026") return "Fill the Holiday Tree (12 Paid Packs in December)";
  if (i.mission) return "Finish Its Mission";
  return i.minLevel <= 1 ? "Free From Level 1" : `Reach Level ${i.minLevel}`;
}

export type BotView = {
  id: string; name: string; shelf: Shelf; how: string; minLevel: number; mission: string | null; pass: string | null;
  /** XP total needed for a level BitBot (null for the free ones and the other shelves). */
  xpNeeded: number | null; limited: boolean; still: string; idles: Record<string, string>;
};

export function bitbotList(stillUrl: (file: string) => string, cap = levelCap()): BotView[] {
  return visibleIcons(cap).filter((i) => !i.subscription).map((i) => ({
    id: i.id,
    name: i.name,
    shelf: shelfOf(i),
    how: howToGet(i),
    minLevel: i.minLevel,
    mission: i.mission ?? null,
    pass: i.pass ?? null,
    xpNeeded: !i.mission && !i.pass && i.minLevel > 1 ? LEVEL_XP[i.minLevel - 1] : null,
    limited: i.mission === "winter-full-tree-2026" || i.mission === "gold-rush-2026-12-16" || i.mission === "crown-rush-2026-12-18",
    still: stillUrl(iconFile(i.id)),
    idles: Object.fromEntries(IDLE_STYLES.filter((s) => s.id !== "still").map((s) => [s.id, `/site/img/idles/${i.id}-${s.id}.svg`])),
  }));
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Server-drawn tile; the script flips its state classes (is-owned / is-locked / is-ready / is-equipped). */
function tile(b: BotView): string {
  const tag = b.limited ? `<span class="bb-tag is-limited">${b.mission === "winter-full-tree-2026" ? "Holiday" : "Limited"}</span>` : b.pass ? `<span class="bb-tag is-pass">${PASS_NAME[b.pass]}</span>` : b.minLevel > 1 && b.shelf === "level" ? `<span class="bb-tag">Lv ${b.minLevel}</span>` : b.shelf === "level" ? `<span class="bb-tag is-free">Free</span>` : "";
  return `<li class="bb-slot" data-bot="${esc(b.id)}"><button type="button" class="bb-tile" aria-haspopup="dialog" aria-label="${esc(b.name)}: ${esc(b.how)}">` +
    `<span class="bb-art"><img src="${esc(b.still)}" alt="" width="96" height="96" loading="lazy" decoding="async"></span>` +
    `<span class="bb-name">${esc(b.name)}</span><span class="bb-how">${esc(b.how)}</span>${tag}` +
    `<span class="bb-meter" hidden><span></span></span><span class="bb-state" aria-hidden="true"></span></button></li>`;
}

/** The page body inside the site chrome. signedIn only changes the starting copy; the script fills the rest. */
export function bitbotsMain(bots: BotView[], signedIn: boolean, cap = levelCap()): string {
  const total = bots.length;
  const shelves = SHELVES.map((s) => {
    const list = bots.filter((b) => b.shelf === s.id);
    return `<section class="bb-shelf" data-shelf="${s.id}" aria-labelledby="bb-h-${s.id}"><div class="bb-shelf-head"><h2 id="bb-h-${s.id}">${s.title}</h2><span class="bb-shelf-count" data-shelf-count>${list.length} BitBots</span></div>` +
      `<p class="bb-blurb">${blurbOf(s, cap)}</p>${s.id === "pass" ? `<p class="bb-blurb"><a href="/pass">See Pack Pass Plans</a></p>` : ""}<ul class="bb-grid" role="list">${list.map(tile).join("")}</ul></section>`;
  }).join("");
  const hero =
    `<section class="bb-hero" aria-labelledby="bb-title"><div class="bb-hero-bot${signedIn ? "" : " is-on"}" data-bb-equipped aria-hidden="true"><img src="${esc(bots[0].idles.aura)}" alt="" width="160" height="160"></div>` +
    `<div class="bb-hero-copy"><p class="bb-kicker">Collect Them All</p><h1 id="bb-title">BitBots</h1>` +
    `<p class="bb-count" data-bb-count>${signedIn ? "Loading Your Collection…" : `${total} BitBots to Collect`}</p>` +
    `<div class="bb-bar" role="progressbar" aria-label="BitBots Collected" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="0" data-bb-bar><span></span></div>` +
    `<p class="bb-sub" data-bb-sub>${signedIn ? "" : `Sign in to see which BitBots you own and how close you are to the next one.`}</p>` +
    (signedIn ? "" : `<p><a class="cb-primary" href="/sign-in?return_to=%2Fbitbots">Sign In to Collect</a></p>`) +
    `</div></section>`;
  const how =
    `<details class="bb-how-strip" data-bb-how open><summary><b>How BitBots Work</b><span>Collect, Equip, Show Off</span></summary><ol role="list">` +
    `<li><b>1. Collect</b><span>Level up, finish missions or join Pack Pass. Every BitBot below says exactly how to get it.</span></li>` +
    `<li><b>2. Equip</b><span>Tap a BitBot you own, pick an idle animation (Aura, Playful, Hyped or Still) and tap Equip.</span></li>` +
    `<li><b>3. Show Off</b><span>Your BitBot is your icon in the header, chat, Live Pulls, the Leaderboard, Friends and your collector profile.</span></li>` +
    `</ol></details>`;
  const closest = `<section class="bb-closest" data-bb-closest hidden aria-labelledby="bb-close-h"><h2 id="bb-close-h">Closest to Unlocking</h2><ul class="bb-close-list" role="list" data-bb-close-list></ul></section>`;
  const jump = `<nav class="bb-jump" aria-label="BitBot Shelves">${SHELVES.map((sh) => `<a href="#bb-h-${sh.id}">${sh.id === "pass" ? "Pack Pass" : sh.title.replace(" BitBots", "")}</a>`).join("")}</nav>`;
  const filter = `<div class="bb-filter" role="group" aria-label="Show"><button type="button" aria-pressed="true" data-bb-filter="all">All</button><button type="button" aria-pressed="false" data-bb-filter="owned">Collected</button><button type="button" aria-pressed="false" data-bb-filter="locked">Locked</button></div>`;
  const dialog = `<dialog class="bb-dialog" data-bb-dialog aria-labelledby="bb-d-name"><div class="bb-d-body" data-bb-d-body></div></dialog>`;
  return `<main id="cbp-main" class="cb-wrap bb-page" tabindex="-1">${hero}${how}${closest}<div class="bb-list-head">${jump}${signedIn ? filter : ""}<p class="bb-status" role="status" data-bb-status></p></div>${shelves}` +
    `<p class="bb-foot">More looks (rings, Holiday Look, emotes) are on <a href="/rewards#customize">Rewards &gt; Customize</a>.</p></main>${dialog}`;
}
