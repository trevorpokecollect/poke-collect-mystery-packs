// The Rip Replay page, cardbit.com/r/<token> (Trevor, Dec 12 2026). Server-drawn poster (pack art, who opened it,
// when, how many cards) with one clear action, "Watch the Rip". The tap starts the normal opening player
// (cardbit-site-replay.js -> CardbitOpening.mount with the stored cards and replay mode on), which also lets iPhone
// play the opening music. Phone first; desktop gets the same page in a two-column poster.
import { isBoosterPackType } from "../core/sealed";
import { STYLES, SITE_CSS_V, appNavTags, assetUrl, fontHints, openingPlayerTags, passTag, pulseTag, replayTag, shareMeta } from "../shell.server";
import { siteFooter, siteHeader, walletScript } from "../pages.server";
import { FAVICON_TAGS } from "../core/favicon";
import { fastUrl } from "../fast-assets";
import { PACK_THUMB_IDS } from "../shell.server";
import { PACK_HUE, replayOffer, type ReplayView } from "./replay.server";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const n = (v: number) => v.toLocaleString("en-US");
const TIER_RANK = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"];
const rank = (t: string | null | undefined) => TIER_RANK.findIndex((x) => x.toLowerCase() === String(t || "").toLowerCase());

/** The pack's live wrapper art (full size for the opening; the 480 px copy for the poster). */
function wrapperArt(slug: string) {
  let full = "";
  try { full = assetUrl(`cardbit-latch-pack-${slug}.webp`); } catch { /* new pack without a wrapper file */ }
  const thumb = (PACK_THUMB_IDS as readonly string[]).includes(slug) ? fastUrl(`pack-${slug}.webp`) : full;
  return { full, thumb: thumb || full };
}

const unitWord = (v: ReplayView) => {
  const cards = v.cards;
  if (cards.every((c) => c.kind === "sealed" && isBoosterPackType(c.sealedType))) return cards.length === 1 ? "Sealed Pack" : "Sealed Packs";
  if (cards.some((c) => c.kind !== "card")) return cards.length === 1 ? "Item" : "Items";
  return cards.length === 1 ? "Card" : "Cards";
};

function head(title: string, description: string, image: string, path: string) {
  return `<meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#101619">
    <meta name="robots" content="noindex, nofollow">
    <meta name="referrer" content="same-origin">
    <title>${esc(title)}</title>
    ${shareMeta({ title, description, image, path })}
    ${FAVICON_TAGS}
    ${fontHints()}
    ${STYLES.map((name) => `<link rel="stylesheet" href="${assetUrl(name)}">`).join("\n    ")}
    <link rel="stylesheet" href="/site/css/cardbit-site.css?v=${SITE_CSS_V}">
    <style>body{margin:0;background:#101619;color:#f6faf9}</style>
    ${pulseTag()}
    ${passTag()}
    ${appNavTags()}`;
}

export function replayPage(v: ReplayView | null, viewer: { own: boolean; signedIn: boolean } | null): string {
  if (!v) {
    const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}<main id="cbp-main" class="cb-wrap cbrp cbrp-missing" tabindex="-1">` +
      `<p class="cb-kicker">Rip Replay</p><h1>This Replay Isn’t Available</h1><p class="cbrp-sub">The collector may have stopped sharing it, or the link is mistyped.</p>` +
      `<p class="cbrp-acts"><a class="cb-primary" href="/packs">Browse Packs</a> <a class="cb-secondary" href="/">See Live Pulls</a></p></main>${siteFooter()}</div>${walletScript}${replayTag()}`;
    return `<!doctype html>\n<html lang="en">\n  <head>\n    ${head("Rip Replay · cardbit", "Open Pokémon packs online on Cardbit.", "cardbit-share.png", "/r")}\n  </head>\n  <body>${body}</body>\n</html>`;
  }
  const art = wrapperArt(v.pack.slug);
  const unit = unitWord(v);
  const best = v.best;
  const hit = best && rank(best.tier) >= 2 ? best : null; // Rare or better makes the headline
  const when = new Date(v.openedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const who = v.by.name;
  const title = hit ? `${who} Pulled ${hit.name} · cardbit` : `${who}’s ${v.pack.name} Rip · cardbit`;
  const description = `Watch the replay of a ${v.pack.name} opening on Cardbit: ${v.cards.length} ${unit.toLowerCase()}${hit ? `, best pull ${hit.tier} ${hit.name}` : ""}. Every pull is a Pokémon card you can keep, ship or sell back.`;
  const image = PACK_HUE[v.pack.id] ? `cardbit-share-${v.pack.id}.png` : "cardbit-share.png";
  const open = v.pack.active ? `/packs/${encodeURIComponent(v.pack.slug)}` : "/packs";
  const openLabel = v.pack.active ? `Open Your Own ${v.pack.name}` : "Open Your Own Pack";
  const byHtml = v.by.profile ? `<a href="${esc(v.by.profile)}">${esc(who)}</a>` : esc(who);
  // Client data: everything the opening player needs. No ids of copies, owners or openings, and no card values
  // (Policies: other collectors never see a collector's card values; Share This Pull images carry none either).
  const data = JSON.stringify({
    token: v.token, own: Boolean(viewer?.own), signedIn: Boolean(viewer?.signedIn), views: v.views, offer: replayOffer(),
    edition: { id: v.pack.id, name: v.pack.name, image: art.full || art.thumb, color: v.pack.color, style: v.pack.style },
    cards: v.cards.map(({ priceBits: _value, ...c }) => c), by: who, openedAt: v.openedAt, when, open, openLabel,
    hit: hit ? { name: hit.name, tier: hit.tier, image: hit.image } : null,
  }).replace(/</g, "\\u003c");
  const ownBox = viewer?.own
    ? `<div class="cbrp-own" data-replay-own><p><strong>This Is Your Replay.</strong> <span data-replay-views>${v.views === 1 ? "1 View" : `${n(v.views)} Views`}</span> So Far. Anyone With the Link Can Watch It.</p><button type="button" class="cb-ghost" data-replay-stop>Stop Sharing</button><p role="status" class="cbrp-status" data-replay-stop-status></p></div>`
    : "";
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader()}` +
    `<main id="cbp-main" class="cbrp" tabindex="-1" style="--cbrp-hue:${esc(v.pack.color)}">` +
    `<section class="cbrp-poster" data-replay-poster aria-labelledby="cbrp-title"><div class="cb-wrap cbrp-grid">` +
    `<div class="cbrp-art">${art.thumb ? `<img src="${esc(art.thumb)}" alt="${esc(v.pack.name)} pack" width="240" height="433" decoding="async" fetchpriority="high">` : ""}</div>` +
    `<div class="cbrp-copy"><p class="cb-kicker">Rip Replay</p><h1 id="cbrp-title">${byHtml} Opened a ${esc(v.pack.name)}</h1>` +
    `<p class="cbrp-sub">${esc(when)} · ${v.cards.length} ${esc(unit)} · Opened on Cardbit</p>` +
    `<p class="cbrp-acts"><button type="button" class="cb-primary cbrp-play" data-replay-play><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>Watch the Rip</button>` +
    `<a class="cb-secondary" href="${esc(open)}">${esc(openLabel)}</a></p>` +
    `<p class="cbrp-note">A replay plays the cards this pack already gave. Watching it never changes or adds a card.</p>${ownBox}</div>` +
    `</div></section>` +
    `<section class="cbrp-theater" data-replay-stage aria-label="Rip Replay" hidden></section>` +
    `<section class="cb-wrap cbrp-after" data-replay-after hidden aria-label="Share and Open">` +
    `<div class="cbrp-cta"><div><h2>Rip Your Own</h2><p>Open packs online, then keep every card in your vault, ship it to your door or sell it back for Cardbits.</p></div><a class="cb-primary" href="${esc(open)}">${esc(openLabel)}</a></div>` +
    `<div class="cbrp-share"><h2>Share This Replay</h2><div class="cbrp-share-row"><button type="button" class="cb-secondary" data-replay-share>Share Link</button><button type="button" class="cb-secondary" data-replay-copy>Copy Link</button><button type="button" class="cb-secondary" data-replay-video>Save Video</button></div><p role="status" class="cbrp-status" data-replay-status></p></div>` +
    `</section></main>${siteFooter()}</div>` +
    `${walletScript}<script>window.cardbitReplay=${data}</script>${openingPlayerTags()}${replayTag()}`;
  return `<!doctype html>\n<html lang="en">\n  <head>\n    ${head(title, description, image, `/r/${v.token}`)}\n  </head>\n  <body>${body}</body>\n</html>`;
}
