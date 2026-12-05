// cardbit.com/holiday (Trevor, Dec 4 2026): Latch's Advent Calendar, 12 Days of Cardbit and the Christmas Eve Mega
// Giveaway on one page. Server-rendered; forms post here and redirect back (refresh never resends). The door reveal
// shows from ?door=N after the redirect and reads the stored claim, so a replay shows the same reward.
// Engines: app/site/promos/holiday.server.ts, app/site/engage/events.server.ts. 404 unless CARDBIT_SITE=on.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { takeToken } from "../site/core/guard.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { appNavTags, assetUrl } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader } from "../site/pages.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { PlayPaused } from "../site/play/limits.server";
import { STATES } from "../giveaway/rules";
import { dealText, seriesView } from "../site/engage/events.server";
import {
  ADVENT_CARD_MIN_DOORS, CATCH_UP_DOOR, HolidayError, MEGA_MAIL_IN_ENTRIES, adventView, joinMega, megaView, openAdventDoor, settleMega,
  type DoorReward, type DoorView,
} from "../site/promos/holiday.server";

const on = () => process.env.CARDBIT_SITE === "on";
/** Local previews only (screenshots): SITE_HOLIDAY_NOW sets the page clock. Ignored on Railway. */
const clock = () => (process.env.SITE_HOLIDAY_NOW && !process.env.RAILWAY_ENVIRONMENT_ID ? new Date(process.env.SITE_HOLIDAY_NOW) : new Date());
const PATH = "/holiday";
const num = (n: number) => n.toLocaleString("en-US");
const TZ = "America/Chicago";
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PACK_TITLES: Record<string, string> = { cobalt: "Mystery Pack", prism: "Booster Pack", gold: "Gold Pack", ember: "Japanese Pack", amethyst: "Wildcard Pack" };

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === new URL(request.url).host || host === request.headers.get("x-forwarded-host");
  } catch {
    return false;
  }
}

const CSS = `
main{max-width:1040px!important;padding:26px 20px!important}
.hd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.hd-hero{position:relative;display:grid;grid-template-columns:1fr auto;gap:18px;align-items:center;padding:6px 4px 18px;border-bottom:1px solid #22363a}
.hd-hero h1{text-align:left;font-size:clamp(1.7rem,4vw,2.4rem);margin:0 0 6px}
.hd-hero p{margin:0;color:var(--muted);max-width:56ch}
.hd-kick{display:inline-block;margin:0 0 10px;padding:6px 12px;border-radius:999px;font:800 11.5px/1 'Cardbit Outfit',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#9ff6f3;background:rgba(0,230,225,.08);border:1px solid rgba(0,230,225,.35)}
.hd-latch{width:132px;height:auto;filter:drop-shadow(0 12px 30px rgba(0,230,225,.25))}
.hd-snow{position:absolute;inset:0;pointer-events:none;overflow:hidden;border-radius:14px}
.hd-snow i{position:absolute;top:-10px;width:5px;height:5px;border-radius:50%;background:#e9fbff;opacity:.55;animation:hd-fall linear infinite}
@keyframes hd-fall{to{transform:translateY(260px) translateX(18px);opacity:0}}
.hd-sec{margin-top:26px}
.hd-sec>h2{font:800 1.35rem/1.2 'Cardbit Outfit',sans-serif;margin:0 0 4px}
.hd-sec>p.hd-lead{margin:0 0 14px;color:var(--muted)}
.hd-stat{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.hd-pill{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;font:800 .8rem 'Cardbit Outfit',sans-serif;background:#13262a;border:1px solid #2b4448;color:#d8f7f5}
.hd-pill.ok{color:#9ff6f3;border-color:rgba(0,230,225,.5)}
.hd-pill.warm{color:#ffd29a;border-color:rgba(255,182,92,.45);background:rgba(255,182,92,.08)}
.hd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;list-style:none;margin:0;padding:0}
.hd-door{position:relative;display:flex;flex-direction:column;gap:6px;min-height:150px;padding:12px;border-radius:14px;background:linear-gradient(160deg,#17262a,#0f181b);border:1px solid #29393d;overflow:hidden}
.hd-door .n{font:800 2rem/1 'Cardbit Outfit',sans-serif;color:#e9fbff}
.hd-door .d{font-size:.78rem;color:#8fa0a3;text-transform:uppercase;letter-spacing:.08em;font-weight:700}
.hd-door .r{margin-top:auto;font-size:.86rem;line-height:1.35;color:#cfe0e1}
.hd-door .r b{font-family:'Cardbit Outfit',sans-serif;color:#fff}
.hd-door .tag{position:absolute;top:10px;right:10px;padding:3px 8px;border-radius:999px;font:800 .66rem 'Cardbit Outfit',sans-serif;letter-spacing:.06em;text-transform:uppercase}
.hd-door.big{background:linear-gradient(160deg,#2a2418,#121a1c 70%);border-color:rgba(255,182,92,.35)}
.hd-door.big .tag{color:#ffd29a;background:rgba(255,182,92,.12);border:1px solid rgba(255,182,92,.4)}
.hd-door.xmas{grid-column:span 2;background:radial-gradient(260px 160px at 80% 10%,rgba(0,230,225,.18),transparent),linear-gradient(160deg,#16303a,#0f181b);border-color:rgba(0,230,225,.45)}
.hd-door.xmas .tag{color:#9ff6f3;background:rgba(0,230,225,.1);border:1px solid rgba(0,230,225,.45)}
.hd-door.open{border-color:#00e6e1;box-shadow:0 0 0 1px #00e6e1 inset,0 0 26px rgba(0,230,225,.25)}
.hd-door.open .n{color:#00e6e1}
.hd-door.opened{background:#0f1a1c;border-color:#1f4a49}
.hd-door.opened .n{color:#5fd8d3}
.hd-door.missed,.hd-door.locked{opacity:.62}
.hd-door.missed .n{text-decoration:line-through;text-decoration-thickness:2px;color:#7f9093}
.hd-door .st{font:800 .78rem 'Cardbit Outfit',sans-serif;color:#9ff6f3}
.hd-door.missed .st{color:#8fa0a3}
.hd-door form{margin:0}
.hd-open{display:block;width:100%;min-height:44px;margin-top:6px;border:0;border-radius:10px;background:#00e6e1;color:#092022;font:800 .95rem 'Cardbit Outfit',sans-serif;cursor:pointer}
.hd-open:hover{background:#3ff0ec}.hd-open:active{transform:scale(.97)}
.hd-card{margin-top:12px;padding:16px;border-radius:14px;background:#0f171a;border:1px solid #2b4448}
.hd-card h3{font:800 1.12rem/1.2 'Cardbit Outfit',sans-serif;margin:0 0 6px}
.hd-cols{display:grid;grid-template-columns:1.2fr 1fr;gap:14px;align-items:start}
.hd-deal{padding:18px;border-radius:16px;background:radial-gradient(400px 200px at 0% 0%,rgba(0,230,225,.14),transparent),#10191c;border:1px solid rgba(0,230,225,.4)}
.hd-deal .t{font:800 1.4rem/1.15 'Cardbit Outfit',sans-serif;margin:6px 0 4px}
.hd-deal .w{color:#cfe0e1;margin:0 0 10px}
.hd-days{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.hd-days li{display:grid;grid-template-columns:56px 1fr auto;gap:10px;align-items:center;padding:8px 10px;border-radius:10px;background:#0f171a;border:1px solid #233236;font-size:.9rem}
.hd-days li .dd{font:800 .85rem 'Cardbit Outfit',sans-serif;color:#9ff6f3}
.hd-days li.live{border-color:#00e6e1;background:#10262a}
.hd-days li.ended{opacity:.55}
.hd-days li .s{font:800 .72rem 'Cardbit Outfit',sans-serif;text-transform:uppercase;letter-spacing:.06em;color:#8fa0a3}
.hd-days li.live .s{color:#00e6e1}
.hd-mega{padding:18px;border-radius:16px;background:radial-gradient(420px 220px at 100% 0%,rgba(255,182,92,.14),transparent),#11191b;border:1px solid rgba(255,182,92,.4)}
.hd-big{font:800 clamp(2rem,5vw,2.6rem)/1 'Cardbit Outfit',sans-serif;color:#ffd29a;margin:4px 0}
.hd-prizes{list-style:none;margin:10px 0;padding:0;display:grid;gap:6px}
.hd-prizes li{display:flex;justify-content:space-between;padding:8px 10px;border-radius:10px;background:#0f171a;border:1px solid #2a3437}
.hd-prizes b{font-family:'Cardbit Outfit',sans-serif}
.hd-earn{margin:10px 0 0;padding-left:18px;color:#cfe0e1;line-height:1.55}
.hd-mine{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin:10px 0}
.hd-mine div{padding:10px;border-radius:10px;background:#0f171a;border:1px solid #2a3437}
.hd-mine b{display:block;font:800 1.2rem 'Cardbit Outfit',sans-serif}
.hd-mine span{font-size:.78rem;color:#8fa0a3}
.hd-join{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end}
.hd-join label{margin:0 0 6px}
.hd-age{display:flex;gap:10px;align-items:flex-start;margin-top:10px;font-weight:400;color:#d3dbe0}
.hd-age input{width:20px;height:20px;min-height:0;margin-top:2px;flex:none;accent-color:#00e6e1}
.hd-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:10px 18px;border:0;border-radius:10px;background:#00e6e1;color:#092022;font:800 1rem 'Cardbit Outfit',sans-serif;text-decoration:none;cursor:pointer}
.hd-btn.warm{background:linear-gradient(135deg,#ffc87a,#f29a2e);color:#17213B}
.hd-rules{margin:22px 0 0;padding:14px 16px 14px 32px;border-radius:12px;background:#0d1416;border:1px solid #233236;color:#9fb0b3;font-size:.86rem;line-height:1.55}
.hd-note{color:#8fa0a3;font-size:.82rem;margin:8px 0 0}
.hd-hash{font:12px ui-monospace,monospace;color:#7f9093;word-break:break-all}
.hd-reveal{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:rgba(4,10,12,.78);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.hd-reveal[hidden]{display:none}
.hd-rbox{position:relative;width:min(420px,100%);padding:26px 22px 20px;border-radius:20px;text-align:center;background:radial-gradient(300px 200px at 50% 0%,rgba(0,230,225,.22),transparent),#111c1f;border:1px solid rgba(0,230,225,.55);box-shadow:0 30px 90px #000c;animation:hd-pop .5s cubic-bezier(.2,1.4,.4,1)}
@keyframes hd-pop{from{transform:scale(.7) rotateX(40deg);opacity:0}}
.hd-rbox img.l{width:110px;height:auto;margin:-70px auto 4px;display:block}
.hd-rbox h2{font:800 1.5rem/1.2 'Cardbit Outfit',sans-serif;margin:4px 0 10px}
.hd-gets{list-style:none;margin:0 0 14px;padding:0;display:grid;gap:8px}
.hd-gets li{padding:10px;border-radius:12px;background:#0d1618;border:1px solid #284044;font:800 1.05rem 'Cardbit Outfit',sans-serif}
.hd-gets li.c{color:#ffd29a}
.hd-gets img{display:block;width:150px;margin:6px auto;border-radius:8px}
.hd-err{margin:14px 0 0}
@media (max-width:760px){.hd-cols{grid-template-columns:1fr}.hd-hero{grid-template-columns:1fr}.hd-latch{display:none}.hd-grid{grid-template-columns:repeat(2,1fr)}.hd-join{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){.hd-snow{display:none}.hd-rbox{animation:none}*{transition:none!important}}
`;

const rewardLine = (r: DoorReward, minBits: number, maxBits: number) => {
  if (r.card) return `<b>1 Holiday Card</b> worth $${minBits / 100}–$${maxBits / 100}`;
  const parts: string[] = [];
  if (r.bits) parts.push(`<b>${num(r.bits)}</b> Bonus Cardbits`);
  if (r.sparks) parts.push(`<b>${num(r.sparks)}</b> Sparks`);
  if (r.xp) parts.push(`<b>${num(r.xp)}</b> XP`);
  return parts.join(" + ") + (r.entries ? `<br><span style="color:#8fa0a3">+${r.entries} Mega Entries</span>` : "");
};

function gotList(d: DoorView) {
  const g = d.got!;
  const li: string[] = [];
  if (g.card) li.push(`<li class="c">${g.card.imageUrl ? `<img alt="" src="${esc(g.card.imageUrl)}" width="150">` : ""}${esc(g.card.title)}<br><span style="font-size:.85rem;color:#9ff6f3">In Your Vault</span></li>`);
  if (g.bits) li.push(`<li>+${num(g.bits)} Bonus Cardbits</li>`);
  if (g.sparks) li.push(`<li>+${num(g.sparks)} Sparks</li>`);
  if (g.xp) li.push(`<li>+${num(g.xp)} XP</li>`);
  if (g.entries) li.push(`<li>+${num(g.entries)} Mega Giveaway Entries</li>`);
  return li.join("");
}

function doorTile(d: DoorView, signedIn: boolean, card: { minBits: number; maxBits: number }) {
  const isCatch = d.door === CATCH_UP_DOOR;
  const wd = isCatch ? "" : WD[new Date(d.day + "T12:00:00Z").getUTCDay()];
  const big = !isCatch && (wd === "Sat" || wd === "Sun" || d.door === 24);
  const cls = ["hd-door", d.state, big ? "big" : "", d.door === 25 ? "xmas" : ""].filter(Boolean).join(" ");
  const label = isCatch ? "Catch-Up Door" : `Door ${d.door}`;
  const tag = d.door === 25 ? `<span class="tag">Christmas</span>` : d.door === 24 ? `<span class="tag">Eve</span>` : big ? `<span class="tag">Big Door</span>` : isCatch ? "" : "";
  const when = isCatch ? "Dec 7–13" : `${wd} · Dec ${d.door}`;
  let body = "";
  if (d.state === "opened") body = `<span class="st">✓ Opened</span><span class="r">${d.got?.card ? `<b>${esc(d.got.card.title)}</b>` : rewardLine({ bits: d.got!.bits, sparks: d.got!.sparks, xp: d.got!.xp }, card.minBits, card.maxBits)}</span>`;
  else if (d.state === "open")
    body = `<span class="r">${rewardLine(d.reward, card.minBits, card.maxBits)}</span>` +
      (signedIn
        ? `<form method="post"><input type="hidden" name="op" value="open"><input type="hidden" name="door" value="${d.door}"><button class="hd-open">Open ${isCatch ? "Catch-Up Door" : "Door"}</button></form>`
        : `<a class="hd-open" style="display:grid;place-items:center;text-decoration:none" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In to Open</a>`);
  else if (d.state === "missed") body = `<span class="st">🔒 Missed</span><span class="r">Locked after its day.</span>`;
  else body = `<span class="r">${rewardLine(d.reward, card.minBits, card.maxBits)}</span>`;
  return `<li class="${cls}" aria-label="${esc(label + ", " + when + ", " + d.state)}">${tag}<span class="n">${isCatch ? "1–6" : d.door}</span><span class="d">${when}</span>${body}</li>`;
}

const snow = () => `<div class="hd-snow" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="left:${(i * 47) % 100}%;animation-duration:${6 + (i % 5)}s;animation-delay:-${(i * 1.7) % 8}s;transform:scale(${0.6 + (i % 4) * 0.2})"></i>`).join("")}</div>`;

async function render(request: Request, err?: string, status = 200) {
  const url = new URL(request.url);
  const customer = await currentCustomer(db, request);
  const now = clock();
  await settleMega(db, () => now).catch((e) => console.error("[holiday] mega settle", e));
  const [advent, mega, deals] = await Promise.all([adventView(db, customer?.id ?? null, now), megaView(db, customer?.id ?? null, now), seriesView(db, undefined, now)]);
  const card = advent.card;
  const doorParam = url.searchParams.get("door");
  const shownDoor = doorParam != null && /^\d{1,2}$/.test(doorParam) ? Number(doorParam) : -1;
  const revealDoor = [advent.catchUp, ...advent.doors].find((d) => d.door === shownDoor && d.got);

  const adventSec = `<section class="hd-sec" aria-labelledby="hd-advent">
    <h2 id="hd-advent">Latch's Advent Calendar</h2>
    <p class="hd-lead">One door a day, Dec 7–25. Every door shows what's behind it, and a door you skip locks after its day. Weekends are Big Doors. Open ${ADVENT_CARD_MIN_DOORS} doors to unlock a real card behind Door 25.</p>
    <div class="hd-stat">
      ${customer ? `<span class="hd-pill ok">${advent.opened} Door${advent.opened === 1 ? "" : "s"} Opened</span><span class="hd-pill ${advent.cardQualified ? "ok" : "warm"}">${advent.cardQualified ? "✓ Door 25 Card Unlocked" : `${Math.max(0, ADVENT_CARD_MIN_DOORS - advent.opened)} More for the Door 25 Card`}</span>` : `<span class="hd-pill">Sign In to Open Doors</span>`}
      <span class="hd-pill">Up to ${num(advent.max.bits)} Bonus Cardbits + ${num(advent.max.sparks)} Sparks + a Card</span>
    </div>
    ${advent.on ? "" : `<p class="hd-pill warm" style="margin-bottom:12px">The calendar opens Monday, Dec 7 at 12:00 AM CT.</p>`}
    <ul class="hd-grid">${doorTile(advent.catchUp, !!customer, card)}${advent.doors.map((d) => doorTile(d, !!customer, card)).join("")}</ul>
    <p class="hd-note">Doors open at 12:00 AM Central Time and lock at 11:59 PM. Bonus Cardbits are promotional: no cash value, and they show as a bonus in your history.</p>
  </section>`;

  const live = deals.find((d) => d.live && !d.ended && d.kind !== "double_sparks") ?? deals.find((d) => d.live && !d.ended);
  const dealDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
  const byDay = new Map<string, typeof deals>();
  for (const d of deals) { const k = dealDay(d.startsAt); byDay.set(k, [...(byDay.get(k) ?? []), d]); }
  const dealsSec = `<section class="hd-sec" aria-labelledby="hd-deals">
    <h2 id="hd-deals">12 Days of Cardbit</h2>
    <p class="hd-lead">A new deal every day, Dec 14–25. Deals start at 12:00 AM CT and end at 11:59 PM CT.</p>
    <div class="hd-cols">
      <div class="hd-deal" role="status">${live
        ? `<span class="hd-pill ok">Today's Deal</span><p class="t">${esc(live.title.replace(/^Day \d+: /, ""))}</p><p class="w">${esc(dealText(live, live.packId ? PACK_TITLES[live.packId] : null))}</p><a class="hd-btn" href="${live.kind === "free_shipping" ? "/vault" : live.kind === "spark_shop_off" ? "/sparks" : live.kind === "spin_sparks" ? "/rewards" : "/packs"}">${live.kind === "free_shipping" ? "Ship Your Cards" : live.kind === "spark_shop_off" ? "Open the Spark Shop" : live.kind === "spin_sparks" ? "Spin Now" : "Open Packs"}</a>`
        : `<span class="hd-pill">Starts Monday, Dec 14</span><p class="t">${deals.length ? "Next Deal Coming Soon" : "12 Deals, 12 Days"}</p><p class="w">Free Shipping Day, Double XP, Double Sparks, a Spark Shop sale, Bonus Cardbits back and extra Mega Giveaway entries.</p>`}
      </div>
      <ol class="hd-days">${[...byDay].map(([day, ds]) => {
        const st = ds.some((d) => d.live && !d.ended) ? "live" : ds.every((d) => d.ended) ? "ended" : "";
        const main = ds.find((d) => d.kind !== "double_sparks") ?? ds[0];
        return `<li class="${st}"><span class="dd">${esc(day)}</span><span>${esc(main.title.replace(/^Day \d+: /, ""))}</span><span class="s">${st === "live" ? "Today" : st === "ended" ? "Ended" : ""}</span></li>`;
      }).join("") || `<li><span class="dd">Dec 14</span><span>Schedule posts soon</span><span class="s"></span></li>`}</ol>
    </div>
  </section>`;

  const closes = new Date(mega.closesAt).toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const total = mega.prizes.reduce((a, b) => a + b, 0);
  const joinForm = `<form method="post" class="hd-card"><input type="hidden" name="op" value="join"><h3>Join the Drawing</h3><p class="hd-note" style="margin-top:0">Join once so your entries count. Entries you earned before joining still count.</p>
    <div class="hd-join"><div><label for="hd-state">Your State</label><select id="hd-state" name="state" required><option value="">Choose…</option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></div><button class="hd-btn warm">Join</button></div>
    <label class="hd-age"><input type="checkbox" name="age" value="on" required> I'm 18 or older and live in the US.</label></form>`;
  const megaSec = `<section class="hd-sec" aria-labelledby="hd-mega">
    <h2 id="hd-mega">Christmas Eve Mega Giveaway</h2>
    <p class="hd-lead">One drawing on ${esc(closes)} CT. ${mega.prizes.length} winners, ${num(total)} Cardbits in prizes. No purchase necessary.</p>
    <div class="hd-cols">
      <div class="hd-mega">
        <span class="hd-pill warm">Grand Prize</span>
        <p class="hd-big">${num(mega.prizes[0])} Cardbits</p>
        <ul class="hd-prizes"><li><span>1st Place</span><b>${num(mega.prizes[0])} Cardbits</b></li>${mega.prizes.length > 1 ? `<li><span>${mega.prizes.length - 1} Runners-Up</span><b>${num(mega.prizes[1])} Cardbits Each</b></li>` : ""}</ul>
        <h3 style="font:800 1rem 'Cardbit Outfit',sans-serif;margin:12px 0 0">How to Earn Entries (Dec 7–24)</h3>
        <ul class="hd-earn"><li>10 per Advent door (20 on Christmas Eve)</li><li>1 per 100 Cardbits you top up (purchased Cardbits only)</li><li>12 Days deals on Dec 22 and Dec 24</li><li>Free by mail: ${MEGA_MAIL_IN_ENTRIES} entries per postcard, one a day (<a href="/official-rules#mega">Official Rules</a>)</li></ul>
      </div>
      <div>
        ${mega.drawn
          ? `<div class="hd-card" role="status"><h3>Winners Drawn</h3><p>${mega.youWon ? `You won ${num(mega.youWon)} Cardbits! They're in your balance.` : "The drawing is done. Winners were notified on Cardbit and by email."}</p></div>`
          : customer
            ? `<div class="hd-card"><h3>Your Entries</h3><div class="hd-mine"><div><b>${num(mega.entries)}</b><span>Total</span></div><div><b>${num(mega.byKind.advent ?? 0)}</b><span>Advent Doors</span></div><div><b>${num(mega.byKind.purchase ?? 0)}</b><span>Top-Ups</span></div><div><b>${num((mega.byKind["12days"] ?? 0) + (mega.byKind["mail-in"] ?? 0))}</b><span>Deals + Mail-In</span></div></div>
               ${mega.joined ? `<span class="hd-pill ok">✓ You're In</span>` : ""}${mega.held ? `<p class="hd-note">Your entries are under review. Email Support@cardbit.com.</p>` : ""}</div>${mega.joined || !mega.on ? "" : joinForm}`
            : `<div class="hd-card"><h3>Sign In to Enter</h3><p class="hd-note" style="margin-top:0">Open Advent doors and top up to collect entries.</p><a class="hd-btn" href="/sign-in?return_to=${encodeURIComponent(PATH)}">Sign In</a></div>`}
        ${mega.commitment ? `<p class="hd-note">Drawing commitment (SHA-256 of the secret seed, shown before the drawing): <span class="hd-hash">${esc(mega.commitment)}</span></p>` : ""}
      </div>
    </div>
  </section>`;

  const reveal = revealDoor
    ? `<div class="hd-reveal" id="hd-reveal" role="dialog" aria-modal="true" aria-labelledby="hd-rt"><div class="hd-rbox"><img class="l" alt="" src="${assetUrl("cardbit-latch-cheer.webp")}" width="110"><h2 id="hd-rt">${revealDoor.door === CATCH_UP_DOOR ? "Catch-Up Door Opened!" : `Door ${revealDoor.door} Opened!`}</h2><ul class="hd-gets">${gotList(revealDoor)}</ul><a class="hd-btn" href="${PATH}" id="hd-close" style="width:100%" autofocus>Nice!</a></div></div>`
    : "";

  return htmlResponse(
    simplePage(
      "Holiday Events",
      `<style>${CSS}</style>
      <div class="hd-hero">${snow()}<div><span class="hd-kick">Holiday Events · Dec 7–25</span><h1>Latch's Holiday Countdown</h1><p>Open a door every day, grab the 12 Days of Cardbit deals, and collect entries for the Christmas Eve Mega Giveaway.</p></div><img class="hd-latch" alt="" src="${assetUrl("cardbit-latch-cheer.webp")}" width="132"></div>
      ${err ? `<p class="err hd-err" role="alert">${esc(err)}</p>` : ""}
      ${adventSec}${dealsSec}${megaSec}
      <ul class="hd-rules">
        <li>For signed-in collectors 18+ in the US. One account per person; doors allow ${3} accounts per internet connection each day.</li>
        <li>Door rewards are fixed. The Door 25 card is picked at random from the Advent card pool; if the pool is empty you get Bonus Cardbits instead. Free alternative by mail in the <a href="/official-rules#advent">Official Rules</a>.</li>
        <li>Cool-off and self-exclusion pause doors. Bonus Cardbits and prizes have no cash value. Staff can't win.</li>
        <li><a href="/official-rules#mega">Official Rules</a> · <a href="/help">How It Works</a> · <a href="/policies">Policies</a></li>
      </ul>${reveal}`,
      siteChromeHead() + appNavTags(),
      { chrome: siteHeader("holiday"), footer: siteFooter() },
    ),
    status,
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  return render(request);
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  const op = String(fd.get("op") ?? "");
  const ip = clientIp(request);
  if (!(await takeToken(`holiday:c:${customer.id}`, { perMinute: 10, perHour: 60 })) || !(await takeToken(`holiday:ip:${ip ?? "?"}`, { perMinute: 30, perHour: 300 })))
    return render(request, "Too Many Tries. Wait a Minute and Try Again.", 429);
  try {
    if (op === "open") {
      const door = Number(fd.get("door"));
      await openAdventDoor(db, customer, door, { ip, now: clock() });
      return new Response(null, { status: 303, headers: { Location: `${PATH}?door=${door}`, "Cache-Control": "no-store" } });
    }
    if (op === "join") {
      await joinMega(db, customer, { region: fd.get("state"), adult: fd.get("age") }, clock());
      return new Response(null, { status: 303, headers: { Location: `${PATH}#hd-mega`, "Cache-Control": "no-store" } });
    }
  } catch (e) {
    if (e instanceof HolidayError) return render(request, e.message, e.status);
    if (e instanceof PlayPaused) return render(request, e.message, 409);
    throw e;
  }
  return render(request, "Choose a door.", 400);
}
