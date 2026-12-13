/** cardbit.com/hits: Shipped Hits wall (Dec 13 2026). Data rules in hits.ts. Phone first; same page on desktop. */
import type { PrismaClient } from "@prisma/client";
import { STYLES } from "../shell.server";
import { page, siteFooter, siteHeader, walletScript } from "../pages.server";
import { displayNames } from "../engage/social/usernames.server";
import { MAILDAY_BITS } from "./mailday";
import { SHIPPED_HITS, hitImage, shortCardName, type ShippedHit } from "./hits";

export type HitTile = { hit: ShippedHit; username: string; cards: string[]; deliveredAt: Date };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (v: number) => v.toLocaleString("en-US");
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });

let cache: { at: number; tiles: HitTile[] } | null = null;
const TTL_MS = 5 * 60_000;

/** Delivered shipments from SHIPPED_HITS, newest delivery first. Never throws: a database error shows the empty state. */
export async function loadHitTiles(db: PrismaClient, list: ShippedHit[] = SHIPPED_HITS, now = Date.now()): Promise<HitTile[]> {
  if (list === SHIPPED_HITS && cache && now - cache.at < TTL_MS) return cache.tiles;
  try {
    const ships = await db.siteShipment.findMany({
      where: { id: { in: list.map((h) => h.shipmentId) }, status: "DELIVERED" },
      select: { id: true, customerId: true, deliveredAt: true, shippedAt: true, updatedAt: true, items: { select: { title: true } } },
    });
    const names = await displayNames(db, ships.map((s) => s.customerId));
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
      });
    }
    tiles.sort((a, b) => b.deliveredAt.getTime() - a.deliveredAt.getTime());
    if (list === SHIPPED_HITS) cache = { at: now, tiles };
    return tiles;
  } catch (e) {
    console.error("[hits] load failed", e);
    return [];
  }
}

const CSS = `
#cardbit-store .cbh{--cy:#00e6e1;max-width:1120px;margin:0 auto;padding:clamp(20px,4vw,44px) clamp(14px,3vw,28px) 56px;color:#f6faf9}
#cardbit-store .cbh :is(h1,h2,h3){font-family:var(--cb-display,'Cardbit Outfit',sans-serif);font-weight:800;letter-spacing:-.015em;margin:0}
#cardbit-store .cbh p{margin:0}
#cardbit-store .cbh-top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px 24px}
#cardbit-store .cbh-kick{display:inline-block;padding:6px 12px;border-radius:999px;font:800 11.5px/1 var(--cb-display,'Cardbit Outfit',sans-serif);letter-spacing:.12em;text-transform:uppercase;color:#9ff6f3;background:rgba(0,230,225,.08);border:1px solid rgba(0,230,225,.3)}
#cardbit-store .cbh-top h1{font-size:clamp(30px,4.6vw,52px);line-height:1.02;margin:10px 0 8px}
#cardbit-store .cbh-top h1 em{font-style:normal;color:var(--cy)}
#cardbit-store .cbh-lede{font-size:clamp(15px,1.3vw,17.5px);line-height:1.5;color:#c8d4d5;max-width:56ch}
#cardbit-store .cbh-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:11px 20px;border-radius:12px;font:800 15.5px/1.1 var(--cb-display,'Cardbit Outfit',sans-serif);text-decoration:none;background:var(--cy);color:#06201f;border:1px solid var(--cy);white-space:nowrap}
#cardbit-store .cbh-grid{list-style:none;margin:clamp(20px,3vw,32px) 0 0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
#cardbit-store .cbh-tile{margin:0;display:flex;flex-direction:column;gap:8px}
#cardbit-store .cbh-ph{display:block;border-radius:16px;overflow:hidden;background:#101619;aspect-ratio:1/1;box-shadow:0 10px 26px rgba(0,0,0,.35);transition:transform .18s ease,box-shadow .18s ease}
#cardbit-store .cbh-ph img{display:block;width:100%;height:100%;object-fit:cover}
#cardbit-store .cbh-ph:hover{transform:translateY(-2px);box-shadow:0 14px 30px rgba(0,230,225,.16)}
#cardbit-store .cbh-who{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font:800 14.5px/1.2 var(--cb-display,'Cardbit Outfit',sans-serif)}
#cardbit-store .cbh-who span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cardbit-store .cbh-who time{flex:none;font:600 12.5px/1.2 var(--cb-body,inherit);color:#93a4a6}
#cardbit-store .cbh-cards{font-size:13px;line-height:1.4;color:#c8d4d5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#cardbit-store .cbh-empty{margin-top:28px;padding:28px 20px;border:1px dashed rgba(0,230,225,.35);border-radius:16px;text-align:center;color:#c8d4d5}
#cardbit-store .cbh-empty h2{font-size:22px;color:#f6faf9;margin-bottom:6px}
#cardbit-store .cbh-note{margin-top:26px;font-size:13.5px;line-height:1.5;color:#93a4a6}
#cardbit-store .cbh-note a{color:var(--cy)}
#cardbit-store .cbh :is(a,button):focus-visible{outline:2px solid #4dfdff;outline-offset:3px}
#cbh-view{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;overflow:visible;max-width:min(92vw,760px);width:100%;color:#f6faf9}
#cbh-view::backdrop{background:rgba(4,8,10,.86)}
#cbh-view figure{margin:0}
#cbh-view img{display:block;width:100%;height:auto;border-radius:18px}
#cbh-view figcaption{margin-top:10px;font:800 16px/1.3 'Cardbit Outfit',sans-serif;text-align:center}
#cbh-view figcaption small{display:block;font:500 13.5px/1.4 sans-serif;color:#c8d4d5;margin-top:3px}
#cbh-view .cbh-x{position:absolute;top:8px;right:8px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(16,22,25,.85);color:#fff;font:700 22px/1 sans-serif;cursor:pointer}
#cbh-view .cbh-x:focus-visible{outline:2px solid #4dfdff;outline-offset:2px}
@media (min-width:640px){#cardbit-store .cbh-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}}
@media (min-width:1000px){#cardbit-store .cbh-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}#cardbit-store .cbh-who{font-size:15.5px}}
@media (prefers-reduced-motion:reduce){#cardbit-store .cbh-ph{transition:none}#cardbit-store .cbh-ph:hover{transform:none}}
`;

// Tap a photo: bigger view in a dialog (Escape or X closes, focus goes back). Without JS the link opens the image.
const SCRIPT = `<script>(()=>{const d=document.getElementById('cbh-view');if(!d||!d.showModal)return;const im=d.querySelector('img'),cap=d.querySelector('figcaption');let back=null;
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a.cbh-ph');if(!a)return;e.preventDefault();back=a;im.src=a.href;im.alt=a.dataset.alt||'';cap.replaceChildren();const b=document.createElement('span');b.textContent=a.dataset.who||'';const s=document.createElement('small');s.textContent=a.dataset.cards||'';cap.append(b,s);d.showModal();d.querySelector('.cbh-x').focus();});
d.addEventListener('click',e=>{if(e.target===d||e.target.closest('.cbh-x'))d.close();});d.addEventListener('close',()=>{im.removeAttribute('src');back&&back.focus();});})();</script>`;

function tileHtml(t: HitTile, i: number): string {
  const cards = t.cards.join(", ");
  const label = `${t.username}'s shipped hit: ${cards}`;
  return `<li class="cbh-tile"><a class="cbh-ph" href="${hitImage(t.hit, 1080)}" data-who="${esc(t.username)}" data-cards="${esc(cards)}" data-alt="${esc(t.hit.alt)}" aria-label="${esc(label)}. View larger">` +
    `<img src="${hitImage(t.hit, 480)}" srcset="${hitImage(t.hit, 480)} 480w, ${hitImage(t.hit, 1080)} 1080w" sizes="(min-width:1000px) 260px, (min-width:640px) 31vw, 47vw" width="480" height="480" alt="${esc(t.hit.alt)}" ${i < 4 ? "" : 'loading="lazy" '}decoding="async"></a>` +
    `<p class="cbh-who"><span>${esc(t.username)}</span><time datetime="${t.deliveredAt.toISOString().slice(0, 10)}">${day(t.deliveredAt)}</time></p>` +
    `<p class="cbh-cards">${esc(cards)}</p></li>`;
}

export function hitsPage(tiles: HitTile[]): string {
  const grid = tiles.length
    ? `<ul class="cbh-grid" aria-label="Shipped hits, newest first">${tiles.map(tileHtml).join("")}</ul>`
    : `<div class="cbh-empty"><h2>First Hits Landing Soon</h2><p>Photos from collectors' Cardbit shipments will show up here.</p></div>`;
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader("hits")}
<style>${CSS}</style>
<main id="cbp-main" class="cbh" tabindex="-1">
  <section class="cbh-top" aria-labelledby="cbh-h1">
    <div>
      <p class="cbh-kick">Mail Day</p>
      <h1 id="cbh-h1">Shipped <em>Hits</em></h1>
      <p class="cbh-lede">Real cards, pulled on Cardbit and shipped home. Every photo here comes from a collector's own mail day.</p>
    </div>
    <a class="cbh-btn" href="/mailday">Send Yours, Get ${n(MAILDAY_BITS)} Cardbits</a>
  </section>
  ${grid}
  <p class="cbh-note">Photos are shared with each collector's permission and Cardbit username. Got a Cardbit package? <a href="/mailday">Send us a photo</a> for ${n(MAILDAY_BITS)} Bonus Cardbits, once per shipment.</p>
</main>
<dialog id="cbh-view" aria-label="Shipped hit photo"><button type="button" class="cbh-x" aria-label="Close">×</button><figure><img alt=""><figcaption></figcaption></figure></dialog>
${siteFooter()}</div>${walletScript}${SCRIPT}`;
  return page("Shipped Hits", "Real Pokémon cards Cardbit collectors pulled and had shipped home, in their own Mail Day photos.", body, STYLES, "/hits");
}
