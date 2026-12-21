/** cardbit.com/hits: Shipped Hits wall (Dec 13 2026). Data rules in hits.ts. Phone first; same page on desktop.
 *  Class prefix is cbsh- (Dec 19 2026): the old cbh- prefix collided with the home hero banner (.cbh = fixed height +
 *  overflow hidden in cardbit-flair.css), which cut the wall off after one screen so the later hits could not be reached. */
import type { PrismaClient } from "@prisma/client";
import { STYLES, passTag, rewardIconUrl } from "../shell.server";
import { AVATAR_COLORS, defaultColor } from "../../lib/cardbit-levels";
import { pullCollectors, type PullCollector } from "../engage/profiles.server";
import { page, siteFooter, siteHeader, walletScript } from "../pages.server";
import { displayNames } from "../engage/social/usernames.server";
import { MAILDAY_BITS } from "./mailday";
import { SHIPPED_HITS, hitImage, hitSrcset, shortCardName, type ShippedHit } from "./hits";
import { dbHitImage, liveMailDayHits } from "./mailday-auto.server";

/** collector = the public profile chip (same name, BitBot, color and Pack Pass frame as Live Pulls), or null when
 *  the collector's profile is private: then the tile shows their username with a plain avatar and no link. */
export type HitTile = { hit: ShippedHit; username: string; cards: string[]; deliveredAt: Date; collector: PullCollector | null; customerId: string };
type CollectorLookup = (db: PrismaClient, ids: string[]) => Promise<Map<string, PullCollector>>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (v: number) => v.toLocaleString("en-US");
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });

let cache: { at: number; tiles: HitTile[] } | null = null;
const TTL_MS = 60_000;

/** Delivered shipments from SHIPPED_HITS, newest delivery first. Never throws: a database error shows the empty state. */
export async function loadHitTiles(db: PrismaClient, given?: ShippedHit[], now = Date.now(), collectorsOf: CollectorLookup = pullCollectors): Promise<HitTile[]> {
  const site = !given;
  if (site && cache && now - cache.at < TTL_MS) return cache.tiles;
  try {
    // The site list = the hand-made rows plus the automatic Mail Day photos (Dec 15 2026) that staff haven't hidden.
    const auto = site ? await liveMailDayHits(db, now) : [];
    const list: ShippedHit[] = given ?? [
      ...SHIPPED_HITS,
      ...auto
        .filter((a) => !SHIPPED_HITS.some((h) => h.shipmentId === a.shipmentId))
        .map((a) => ({ shipmentId: a.shipmentId, v480: a.v480, v1080: a.v1080, alt: a.alt, src: { 240: dbHitImage(a, 240), 360: dbHitImage(a, 360), 480: dbHitImage(a, 480), 1080: dbHitImage(a, 1080) } })),
    ];
    const ships = await db.siteShipment.findMany({
      where: { id: { in: list.map((h) => h.shipmentId) }, status: "DELIVERED" },
      select: { id: true, customerId: true, deliveredAt: true, shippedAt: true, updatedAt: true, items: { select: { title: true } } },
    });
    const ids = ships.map((s) => s.customerId);
    const [names, collectors] = await Promise.all([
      displayNames(db, ids),
      collectorsOf(db, ids).catch((e) => (console.error("[hits] collectors failed", e), new Map<string, PullCollector>())),
    ]);
    const byId = new Map(ships.map((s) => [s.id, s]));
    const tiles: HitTile[] = [];
    for (const hit of list) {
      const s = byId.get(hit.shipmentId);
      if (!s) continue;
      tiles.push({
        hit,
        username: names.get(s.customerId) ?? "Collector",
        cards: s.items.map((i) => shortCardName(i.title)),
        deliveredAt: s.deliveredAt ?? s.shippedAt ?? s.updatedAt,
        collector: collectors.get(s.customerId) ?? null,
        customerId: s.customerId,
      });
    }
    tiles.sort((a, b) => b.deliveredAt.getTime() - a.deliveredAt.getTime());
    if (site) cache = { at: now, tiles };
    return tiles;
  } catch (e) {
    console.error("[hits] load failed", e);
    return [];
  }
}

const CSS = `
#cardbit-store .cbsh{--cy:#00e6e1;max-width:1120px;margin:0 auto;padding:clamp(20px,4vw,44px) clamp(14px,3vw,28px) 56px;color:#f6faf9}
#cardbit-store .cbsh :is(h1,h2,h3){font-family:var(--cb-display,'Cardbit Outfit',sans-serif);font-weight:800;letter-spacing:-.015em;margin:0}
#cardbit-store .cbsh p{margin:0}
#cardbit-store .cbsh-top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px 24px}
#cardbit-store .cbsh-kick{display:inline-block;padding:6px 12px;border-radius:999px;font:800 11.5px/1 var(--cb-display,'Cardbit Outfit',sans-serif);letter-spacing:.12em;text-transform:uppercase;color:#9ff6f3;background:rgba(0,230,225,.08);border:1px solid rgba(0,230,225,.3)}
#cardbit-store .cbsh-top h1{font-size:clamp(30px,4.6vw,52px);line-height:1.02;margin:10px 0 8px}
#cardbit-store .cbsh-top h1 em{font-style:normal;color:var(--cy)}
#cardbit-store .cbsh-lede{font-size:clamp(15px,1.3vw,17.5px);line-height:1.5;color:#c8d4d5;max-width:56ch}
#cardbit-store .cbsh-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:11px 20px;border-radius:12px;font:800 15.5px/1.1 var(--cb-display,'Cardbit Outfit',sans-serif);text-decoration:none;background:var(--cy);color:#06201f;border:1px solid var(--cy);white-space:nowrap}
#cardbit-store .cbsh-grid{list-style:none;margin:clamp(20px,3vw,32px) 0 0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
#cardbit-store .cbsh-tile{margin:0;display:flex;flex-direction:column;gap:8px}
#cardbit-store .cbsh-ph{display:block;border-radius:16px;overflow:hidden;background:#101619;aspect-ratio:1/1;box-shadow:0 10px 26px rgba(0,0,0,.35);transition:transform .18s ease,box-shadow .18s ease}
#cardbit-store .cbsh-ph img{display:block;width:100%;height:100%;object-fit:cover}
#cardbit-store .cbsh-ph:hover{transform:translateY(-2px);box-shadow:0 14px 30px rgba(0,230,225,.16)}
#cardbit-store .cbsh-who{display:flex;align-items:center;gap:9px;min-width:0;padding:6px 8px 6px 6px;border-radius:14px;background:#161e21;border:1px solid rgba(255,255,255,.07);color:inherit;text-decoration:none}
#cardbit-store a.cbsh-who{transition:border-color .18s ease,background .18s ease}
#cardbit-store a.cbsh-who:hover{border-color:rgba(0,230,225,.45);background:#1a2427}
#cardbit-store .cbsh-av{position:relative;flex:none;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--c,#2a3a3e);color:var(--f,#fff);font:800 14px/1 var(--cb-display,'Cardbit Outfit',sans-serif);box-shadow:0 0 0 2px rgba(255,255,255,.12)}
#cardbit-store .cbsh-av img{width:100%;height:100%;border-radius:50%;object-fit:cover}
#cardbit-store .cbsh-nm{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
#cardbit-store .cbsh-nm b{font:800 14.5px/1.15 var(--cb-display,'Cardbit Outfit',sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cardbit-store .cbsh-nm small{font:600 12px/1.2 var(--cb-body,inherit);color:#93a4a6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cardbit-store a.cbsh-who .cbsh-nm small{color:#7fe9e6}
#cardbit-store .cbsh-cards{font-size:13px;line-height:1.4;color:#c8d4d5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#cardbit-store .cbsh-date{margin-top:-4px!important;font-size:12px;color:#93a4a6}
#cardbit-store .cbsh-empty{margin-top:28px;padding:28px 20px;border:1px dashed rgba(0,230,225,.35);border-radius:16px;text-align:center;color:#c8d4d5}
#cardbit-store .cbsh-empty h2{font-size:22px;color:#f6faf9;margin-bottom:6px}
#cardbit-store .cbsh p.cbsh-note{margin-top:28px;font-size:13.5px;line-height:1.5;color:#93a4a6}
#cardbit-store .cbsh-note a{color:var(--cy)}
#cardbit-store .cbsh :is(a,button):focus-visible{outline:2px solid #4dfdff;outline-offset:3px}
#cbsh-view{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;overflow:visible;max-width:min(92vw,760px);width:100%;color:#f6faf9}
#cbsh-view::backdrop{background:rgba(4,8,10,.86)}
#cbsh-view figure{margin:0}
#cbsh-view img{display:block;width:100%;height:auto;border-radius:18px}
#cbsh-view figcaption{margin-top:10px;font:800 16px/1.3 'Cardbit Outfit',sans-serif;text-align:center}
#cbsh-view figcaption small{display:block;font:500 13.5px/1.4 sans-serif;color:#c8d4d5;margin-top:3px}
#cbsh-view .cbsh-x{position:absolute;top:8px;right:8px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(16,22,25,.85);color:#fff;font:700 22px/1 sans-serif;cursor:pointer}
#cbsh-view .cbsh-x:focus-visible{outline:2px solid #4dfdff;outline-offset:2px}
@media (min-width:640px){#cardbit-store .cbsh-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}}
@media (min-width:1000px){#cardbit-store .cbsh-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}#cardbit-store .cbsh-av{width:44px;height:44px}#cardbit-store .cbsh-nm b{font-size:15.5px}}
@media (prefers-reduced-motion:reduce){#cardbit-store .cbsh-ph,#cardbit-store a.cbsh-who{transition:none}#cardbit-store .cbsh-ph:hover{transform:none}}
`;

// Tap a photo: bigger view in a dialog (Escape or X closes, focus goes back). Without JS the link opens the image.
const SCRIPT = `<script>(()=>{const d=document.getElementById('cbsh-view');if(!d||!d.showModal)return;const im=d.querySelector('img'),cap=d.querySelector('figcaption');let back=null;
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a.cbsh-ph');if(!a)return;e.preventDefault();back=a;im.src=a.href;im.alt=a.dataset.alt||'';cap.replaceChildren();const b=document.createElement('span');b.textContent=a.dataset.who||'';const s=document.createElement('small');s.textContent=a.dataset.cards||'';cap.append(b,s);d.showModal();d.querySelector('.cbsh-x').focus();});
d.addEventListener('click',e=>{if(e.target===d||e.target.closest('.cbsh-x'))d.close();});d.addEventListener('close',()=>{im.removeAttribute('src');back&&back.focus();});})();
(()=>{function f(){if(!window.CardbitPass||!window.CardbitPass.frame)return;document.querySelectorAll('.cbsh-av[data-tier]').forEach(a=>{if(a.dataset.tier)window.CardbitPass.frame(a,a.dataset.tier,{noScarf:a.dataset.noscarf==='1'})})}if(document.readyState==='complete')f();else addEventListener('load',f);})();</script>`;

const colorOf = (id: string) => AVATAR_COLORS.find((c) => c.id === id) ?? AVATAR_COLORS[0];
const initialsOf = (name: string) => (/^Collector\s/.test(name) ? name.replace(/^Collector\s*/, "").slice(0, 2) : name.slice(0, 2).toUpperCase());

/** The collector under each photo: public profile = BitBot + name + "View Profile" link; private = username only. */
function whoHtml(t: HitTile): string {
  const c = t.collector;
  if (!c) {
    const col = colorOf(defaultColor(t.customerId));
    return `<p class="cbsh-who"><span class="cbsh-av" style="--c:${col.bg};--f:${col.fg}" aria-hidden="true">${esc(initialsOf(t.username))}</span><span class="cbsh-nm"><b>${esc(t.username)}</b><small>Cardbit Collector</small></span></p>`;
  }
  const col = colorOf(c.color);
  const icon = rewardIconUrl(c.iconId);
  const ring = c.ring ?? c.tier ?? "";
  return `<a class="cbsh-who" href="${esc(c.profile)}" aria-label="${esc(c.name)}'s collector profile">` +
    `<span class="cbsh-av"${ring ? ` data-tier="${esc(ring)}"` : ""}${c.noScarf ? ' data-noscarf="1"' : ""} style="--c:${col.bg};--f:${col.fg}" aria-hidden="true">${icon ? `<img src="${esc(icon)}" alt="" width="44" height="44" loading="lazy" decoding="async">` : esc(initialsOf(c.name))}</span>` +
    `<span class="cbsh-nm"><b>${esc(c.name)}</b><small>View Profile</small></span></a>`;
}

function tileHtml(t: HitTile, i: number): string {
  const cards = t.cards.join(", ");
  const who = t.collector?.name ?? t.username;
  const label = `${who}'s shipped hit: ${cards}`;
  return `<li class="cbsh-tile"><a class="cbsh-ph" href="${hitImage(t.hit, 1080)}" data-who="${esc(who)}" data-cards="${esc(cards)}" data-alt="${esc(t.hit.alt)}" aria-label="${esc(label)}. View larger">` +
    `<img src="${hitImage(t.hit, 360)}" srcset="${hitSrcset(t.hit)}" sizes="(min-width:1000px) 260px, (min-width:640px) 31vw, 47vw" width="480" height="480" alt="${esc(t.hit.alt)}" ${i < 4 ? "" : 'loading="lazy" '}decoding="async"></a>` +
    whoHtml(t) + `<p class="cbsh-cards">${esc(cards)}</p><p class="cbsh-date"><time datetime="${t.deliveredAt.toISOString().slice(0, 10)}">Delivered ${day(t.deliveredAt)}</time></p></li>`;
}

export function hitsPage(tiles: HitTile[]): string {
  const grid = tiles.length
    ? `<ul class="cbsh-grid" aria-label="Shipped hits, newest first">${tiles.map(tileHtml).join("")}</ul>`
    : `<div class="cbsh-empty"><h2>First Hits Landing Soon</h2><p>Photos from collectors' Cardbit shipments will show up here.</p></div>`;
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader("hits")}
<style>${CSS}</style>
<main id="cbp-main" class="cbsh" tabindex="-1">
  <section class="cbsh-top" aria-labelledby="cbsh-h1">
    <div>
      <p class="cbsh-kick">Mail Day</p>
      <h1 id="cbsh-h1">Shipped <em>Hits</em></h1>
      <p class="cbsh-lede">Real cards, pulled on Cardbit and shipped home. Every photo here comes from a collector's own mail day.</p>
    </div>
    <a class="cbsh-btn" href="/mailday">Send Yours, Get ${n(MAILDAY_BITS)} Cardbits</a>
  </section>
  ${grid}
  <p class="cbsh-note">Photos are shared with each collector's permission and Cardbit username. Tap a name to see their public collector profile. Got a Cardbit package? <a href="/mailday">Send us a photo</a> for ${n(MAILDAY_BITS)} Bonus Cardbits, once per shipment.</p>
</main>
<dialog id="cbsh-view" aria-label="Shipped hit photo"><button type="button" class="cbsh-x" aria-label="Close">×</button><figure><img alt=""><figcaption></figcaption></figure></dialog>
${siteFooter()}</div>${walletScript}${tiles.some((t) => t.collector?.ring || t.collector?.tier) ? passTag() : ""}${SCRIPT}`;
  return page("Shipped Hits", "Real Pokémon cards Cardbit collectors pulled and had shipped home, in their own Mail Day photos.", body, STYLES, "/hits");
}
