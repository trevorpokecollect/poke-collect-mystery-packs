// Gift Packs (Trevor, Dec 12 2026: "We can do gift packs"): cardbit.com/gift-packs. Dec 13 2026: reached from the gift
// button next to each friend on Friends (?to=<friendship id>); "Who It's For" is an explicit choice of a Cardbit
// friend (straight to their account), an email we send, or a link the buyer shares. Pick a pack, say who it's from and
// send it with Cardbits. The friend gets a private link (/gift/<token>), by email when one is typed, and the buyer can
// copy, text or share it. Below: My Gift Packs with each gift's status, its link, and Cancel for unopened gifts.
// Rules: app/site/promos/pack-gifts.server.ts. SITE_GIFT_PACKS=off hides sending. 404 unless CARDBIT_SITE=on.
import { randomUUID } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { SitePackGift } from "@prisma/client";
import db from "../db.server";
import { currentCustomer, siteOrigin } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { GuardRefused, assertRate } from "../site/core/guard.server";
import { balanceOf } from "../site/core/ledger.server";
import { fastUrl } from "../site/fast-assets";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { packSlug, publicPacks } from "../site/seo-content.server";
import { giftPackName, packGiftMailer } from "../site/promos/pack-gift-mail.server";
import { friendsView } from "../site/engage/social/friends.server";
import {
  GIFT_PACK_DAYS,
  GIFT_PACK_MESSAGE_MAX,
  MAX_OPEN,
  PackGiftError,
  cancelPackGift,
  deliverPackGift,
  giftLink,
  myPackGifts,
  packGiftStatus,
  packGiftsOn,
  parsePackGiftForm,
  sendPackGift,
  canSendPackGifts,
} from "../site/promos/pack-gifts.server";

const on = () => process.env.CARDBIT_SITE === "on";
const PATH = "/gift-packs";
const fmt = (n: number) => n.toLocaleString("en-US");
const thumb = (packId: string) => fastUrl(`pack-${packSlug(packId)}.webp`);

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

type Customer = NonNullable<Awaited<ReturnType<typeof currentCustomer>>>;
type Flash = { ok?: string; error?: string };
type Pack = Awaited<ReturnType<typeof publicPacks>>[number];

type Friend = { id: string; name: string; bg: string; fg: string; online: boolean };
const myFriends = async (customerId: string): Promise<Friend[]> =>
  friendsView(db, customerId).then((v) => v.friends.map((f) => ({ id: f.id, name: f.name, bg: f.bg, fg: f.fg, online: f.online })), () => []);

async function page(customer: Customer | null, opts: { flash?: Flash; prior?: Record<string, string>; pick?: string | null; to?: string | null; sent?: SitePackGift | null } = {}) {
  const packs = (await publicPacks(db)).filter((p) => p.remaining > 0 && p.priceBits > 0);
  const [mine, balance, isUnlocked] = customer
    ? await Promise.all([myPackGifts(db, customer.id), balanceOf(db, customer.id), canSendPackGifts(db, customer)])
    : [[] as SitePackGift[], 0, false];
  const friends = customer ? await myFriends(customer.id) : [];
  const titles = new Map((await db.sitePack.findMany({ select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  const nameOf = (id: string) => giftPackName(id, titles.get(id) ?? id);
  const prior = opts.prior ?? {};
  const pickId = (prior.pack || opts.pick) && packs.some((p) => p.id === (prior.pack || opts.pick)) ? (prior.pack || opts.pick)! : packs[0]?.id ?? "";
  const picked = packs.find((p) => p.id === pickId) ?? null;
  const v = (k: string, d = "") => esc(prior[k] ?? d);
  const fromDefault = customer?.username ?? "";
  const toFriend = prior.friend || opts.to || "";
  const sendTo = ["friend", "email", "link"].includes(prior.send_to) ? prior.send_to : opts.to || friends.length ? "friend" : "email";
  const pickFriend = friends.some((f) => f.id === toFriend) ? toFriend : friends.length === 1 ? friends[0].id : "";
  const friendChips = friends
    .map((f) => `<label class="fc"><input type="radio" name="friend" value="${esc(f.id)}" data-name="${esc(f.name)}"${f.id === pickFriend ? " checked" : ""}><i style="background:${esc(f.bg)};color:${esc(f.fg)}">${esc(f.name.slice(0, 1).toUpperCase())}</i><span>${esc(f.name)}</span>${f.online ? '<em class="dot" aria-label="Online"></em>' : ""}</label>`)
    .join("");
  const opt = (val: string, title: string, sub: string) => `<label class="to"><input type="radio" name="send_to" value="${val}" id="st-${val}"${sendTo === val ? " checked" : ""}><span><b>${title}</b><small>${sub}</small></span></label>`;
  const whoBox = `<fieldset class="who"><legend><span class="n">2</span>Who It's For</legend>
    <div class="tos" role="radiogroup" aria-label="How It Gets to Them">
      ${opt("friend", "A Cardbit Friend", "Goes straight to their account")}
      ${opt("email", "Email It to Them", "We email them a link to open it")}
      ${opt("link", "I'll Text or Share It", "You get a link to send them")}
    </div>
    <div class="pane p-friend">${friends.length
      ? `<p class="lab">Pick a Friend</p><div class="fcs" role="radiogroup" aria-label="Friend">${friendChips}</div><p class="fine left">They get a notice on Cardbit and an email, and only their account can open it.</p>`
      : `<p class="fine left">You don't have friends on Cardbit yet. <a href="/friends">Add Friends</a>, or send it by email or link instead.</p>`}</div>
    <div class="pane p-email"><div class="two"><div><label for="remail">Their Email</label><input id="remail" name="recipient_email" type="email" maxlength="200" autocomplete="off" value="${v("recipient_email")}"></div>
      <div><label for="rname">Their Name <small>(Optional)</small></label><input id="rname" name="recipient_name" maxlength="40" value="${v("recipient_name")}"></div></div>
      <p class="fine left">We email them a link. They make a free account and open it. You also get the link to share.</p></div>
    <div class="pane p-link"><label for="rname2">Their Name <small>(Optional, So You Can Tell Your Gifts Apart)</small></label><input id="rname2" name="recipient_name_link" maxlength="40" value="${v("recipient_name_link")}">
      <p class="fine left">After you send it, you get a link to text or share. Anyone with the link can open it, so send it only to them.</p></div>
    <label for="fname">From</label><input id="fname" name="from_name" maxlength="40" required value="${v("from_name", fromDefault)}">
    <label for="msg">Message <small>(Optional, <span id="msgleft">${GIFT_PACK_MESSAGE_MAX}</span> Left)</small></label>
    <textarea id="msg" name="message" maxlength="${GIFT_PACK_MESSAGE_MAX}" rows="3" placeholder="Good luck! Hope you pull something shiny.">${v("message")}</textarea>
  </fieldset>`;
  const flash = opts.flash;
  const msg = flash?.error ? `<p class="err" role="alert">${esc(flash.error)}</p>` : flash?.ok ? `<p class="note ok" role="status">${esc(flash.ok)}</p>` : "";
  const tiles = packs
    .map((p: Pack) => `<label class="pk"><input type="radio" name="pack" value="${esc(p.id)}" data-price="${p.priceBits}" data-name="${esc(nameOf(p.id))}" data-img="${esc(thumb(p.id))}"${p.id === pickId ? " checked" : ""}><img src="${esc(thumb(p.id))}" alt="" width="120" height="217" loading="lazy"><span class="pn">${esc(nameOf(p.id))}</span><span class="pp">${fmt(p.priceBits)} Cardbits</span></label>`)
    .join("");
  const sending = packGiftsOn();
  const short = picked && customer ? Math.max(0, picked.priceBits - balance) : 0;
  const button = !sending
    ? `<button class="btn cta" disabled>Coming Soon</button>`
    : !customer
      ? `<a class="btn cta" href="/sign-in?return_to=${encodeURIComponent(PATH + (pickId ? `?pack=${pickId}` : ""))}">Sign In to Send a Gift</a>`
      : !isUnlocked
        ? `<a class="btn cta" href="/cardbits">Buy Cardbits to Unlock Gifting</a><p class="fine">Gift Packs Unlock With Your First Top-Up.</p>`
        : `<button class="btn cta" type="submit" id="go"${!picked ? " disabled" : ""}>Send Gift · <span id="gprice">${fmt(picked?.priceBits ?? 0)}</span> Cardbits</button>
           <p class="fine short" id="short"${short > 0 ? "" : " hidden"}>You Need <b id="shortn">${fmt(short)}</b> More Cardbits. <a href="/cardbits">Buy Cardbits</a></p>`;
  const sent = opts.sent ? sentBox(opts.sent, nameOf(opts.sent.packId)) : "";

  return simplePage(
    "Gift a Pack",
    `<style>${CSS}</style>
    <header class="hero">
      <p class="kicker">Gift a Pack</p>
      <h1 class="title">Send a Friend a Pack</h1>
      <p class="sub">Pick a pack, pick who it's for and pay with your Cardbits. A friend on Cardbit gets it right in their account. Anyone else gets a link to make a free account and open it. The real cards they pull are theirs to keep, sell back or ship.</p>
      <ol class="steps"><li><span>1</span>Pick a Pack</li><li><span>2</span>Pick Who It's For</li><li><span>3</span>Send It</li></ol>
    </header>${msg}${sent}
    ${packs.length ? `<form method="post" id="gpform" class="grid" novalidate>
      <input type="hidden" name="op" value="send"><input type="hidden" name="request_id" value="${randomUUID()}"><input type="hidden" name="price" id="price" value="${picked?.priceBits ?? ""}">
      <div class="col">
        <fieldset><legend><span class="n">1</span>Pack</legend><div class="pks" role="radiogroup" aria-label="Pack">${tiles}</div>
          <p class="fine left">Your friend's pack is drawn from the live pool when they open it, with the same odds as any pack. If it sells out first, they pick another pack at or under this price and the leftover Cardbits come back to you.</p></fieldset>
        ${whoBox}
      </div>
      <aside class="col side">
        <div class="preview" aria-live="polite">
          <div class="pimg"><img id="pimg" src="${esc(picked ? thumb(picked.id) : "")}" alt="" width="240" height="434"></div>
          <dl class="pmeta"><div><dt>Pack</dt><dd id="pname">${esc(picked ? nameOf(picked.id) : "")}</dd></div><div><dt>To</dt><dd id="pto">Your Friend</dd></div><div><dt>From</dt><dd id="pfrom">${esc(fromDefault || "You")}</dd></div>${customer ? `<div><dt>Your Balance</dt><dd><span id="bal" data-bal="${balance}">${fmt(balance)}</span> Cardbits</dd></div>` : ""}</dl>
          <p class="pmsg" id="pmsg" hidden></p>
          <div class="ctabar">${button}</div>
          <p class="fine">Paid From Your Cardbits. Not Opened in ${GIFT_PACK_DAYS} Days? The Cardbits Come Back to You, and You Can Cancel Any Time Before They Open It. For Collectors 18+ in the US. <a href="/policies#gift-packs">Gift Pack Terms</a></p>
        </div>
      </aside>
    </form>` : `<p class="note ok">Every Pack Is Sold Out Right Now. Check Back After the Next Restock.</p>`}
    ${customer ? mineBox(mine, nameOf) : ""}
    ${walletScript}${SHARE_JS}${FORM_JS}`,
    siteChromeHead() + appNavTags() + passTag(),
    { chrome: siteHeader("gift-packs"), footer: siteFooter(), index: PATH, description: "Gift a pack of real Pokémon cards: pay with Cardbits and send your friend a link to open it on Cardbit." },
  );
}

const shareButtons = (link: string, name: string) =>
  `<div class="share" data-link="${esc(link)}" data-text="${esc(`I sent you a ${name} on Cardbit! Open it here:`)}">
    <input class="lnk" readonly value="${esc(link)}" aria-label="Gift Link" onfocus="this.select()">
    <div class="sbtns"><button type="button" class="btn sm" data-copy>Copy Link</button><button type="button" class="btn sm ghost" data-share hidden>Share</button><a class="btn sm ghost" data-sms href="sms:?&body=${esc(encodeURIComponent(`I sent you a ${name} on Cardbit! Open it here: ${link}`))}">Text It</a></div>
  </div>`;

function sentBox(g: SitePackGift, name: string) {
  const link = giftLink(siteOrigin(), g.token);
  return `<section class="sent" aria-labelledby="sent-h"><img src="${esc(thumb(g.packId))}" alt="" width="96" height="174"><div>
    <h2 id="sent-h">Gift Sent!</h2>
    ${g.recipientId
      ? `<p>It's Waiting in ${esc(g.recipientName ?? "Your Friend")}'s Account. We Sent Them a Notice and an Email, and Only They Can Open It.</p>`
      : `<p>${g.recipientEmail ? `We Emailed the Link to ${esc(g.recipientEmail)}. You Can Also Share It Yourself:` : "Send This Link to Your Friend. Anyone With It Can Open the Pack, So Share It Only With Them:"}</p>
    ${shareButtons(link, name)}`}</div></section>`;
}

function mineBox(mine: SitePackGift[], nameOf: (id: string) => string) {
  if (!mine.length) return `<section id="mine" class="mine"><h2>My Gift Packs</h2><p class="fine left">Gifts you send show up here, with their link and status.</p></section>`;
  const rows = mine
    .map((g) => {
      const name = nameOf(g.packId);
      const live = g.status === "ACTIVE";
      const to = g.recipientName || g.recipientEmail || "Shared by Link";
      return `<li class="gp s-${g.status.toLowerCase()}">
        <img src="${esc(thumb(g.packId))}" alt="" width="54" height="98" loading="lazy">
        <div class="gi"><b>${esc(name)} · ${fmt(g.priceBits)} Cardbits</b><span>To ${esc(to)}</span><span class="st">${esc(packGiftStatus(g))}</span>
          ${live ? `<span>Open By ${esc(g.expiresAt.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }))}</span>` : ""}
          ${g.returnedBits > 0 && g.status === "OPENED" ? `<span>${fmt(g.returnedBits)} Cardbits Came Back to You (They Picked a Lower-Priced Pack)</span>` : ""}
        </div>
        ${live ? `<div class="acts">${g.recipientId ? "" : `<details><summary>Show Link</summary>${shareButtons(giftLink(siteOrigin(), g.token), name)}</details>`}
          <form method="post" data-confirm="Cancel this gift? Your ${fmt(g.priceBits - g.returnedBits)} Cardbits come back right away and the link stops working."><input type="hidden" name="op" value="cancel"><input type="hidden" name="id" value="${esc(g.id)}"><button class="btn sm ghost">Cancel Gift</button></form></div>` : ""}
      </li>`;
    })
    .join("");
  return `<section id="mine" class="mine"><h2>My Gift Packs</h2><ul>${rows}</ul><p class="fine left">Up to ${MAX_OPEN} gifts can wait to be opened at once.</p></section>`;
}

const CSS = `
body{place-items:start center;padding:24px 16px 48px}
main{max-width:1080px;background:radial-gradient(700px 320px at 50% -60px,#00e6e126,transparent 70%),linear-gradient(180deg,#172326 0%,var(--panel) 260px)}
.hero{text-align:center;padding:4px 0 6px}
.kicker{display:inline-block;margin:0 0 8px;padding:4px 12px;border-radius:999px;border:1px solid #00e6e166;background:#00e6e114;color:var(--accent);font:800 .75rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
.title{font:800 clamp(2rem,6.5vw,3.2rem)/1.05 'Cardbit Outfit',system-ui,sans-serif;margin:0 0 8px}
.hero .sub{max-width:620px;margin:0 auto 14px}
.steps{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 18px;list-style:none;padding:0;margin:0;color:#d3dbe0;font-size:.92rem}
.steps li{display:flex;align-items:center;gap:8px}.steps span,.n{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#00e6e122;color:var(--accent);font:800 .8rem 'Cardbit Outfit',system-ui,sans-serif}
.ok{text-align:center;margin:14px 0 0}.err{margin:14px 0 0}
.grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:22px;margin-top:22px;align-items:start}
fieldset{border:1px solid var(--line);border-radius:14px;padding:14px 16px 16px;margin:0 0 16px;background:#0d1416aa;min-width:0}
legend{display:flex;align-items:center;gap:8px;padding:0 6px;font:800 1.05rem 'Cardbit Outfit',system-ui,sans-serif}
.pks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.pk{position:relative;margin:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 6px 8px;border-radius:12px;border:1px solid #3b4a4e;background:#101a1c;cursor:pointer;text-align:center}
.pk img{width:100%;max-width:86px;height:auto;aspect-ratio:120/217;object-fit:contain;filter:drop-shadow(0 8px 14px #000a)}
.pk input{position:absolute;opacity:0;pointer-events:none}
.pn{font:800 .86rem/1.15 'Cardbit Outfit',system-ui,sans-serif;color:var(--ink);margin-top:4px}.pp{color:var(--muted);font-size:.76rem}
.pk:has(input:checked){border-color:var(--accent);background:#00e6e114;box-shadow:0 0 0 2px #00e6e144}
.pk:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
label small{font-weight:400;color:var(--muted)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two label{margin-top:0}
textarea{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #3b4a4e;background:#0d1416;color:var(--ink);font:inherit;resize:vertical}
.fine.left{text-align:left;margin:8px 0 0}
.tos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 4px}
.to{position:relative;margin:0;display:block;cursor:pointer}.to input{position:absolute;opacity:0;pointer-events:none}
.to span{display:flex;flex-direction:column;gap:2px;height:100%;box-sizing:border-box;padding:10px 12px;border-radius:12px;border:1px solid #3b4a4e;background:#101a1c}
.to b{font:800 .92rem/1.2 'Cardbit Outfit',system-ui,sans-serif;color:var(--ink)}.to small{color:var(--muted);font-size:.78rem;line-height:1.3}
.to:has(input:checked) span{border-color:var(--accent);background:#00e6e114;box-shadow:0 0 0 2px #00e6e144}.to:has(input:focus-visible) span{outline:2px solid var(--accent);outline-offset:2px}
.pane{display:none;margin:10px 0 4px;padding:12px;border-radius:12px;background:#0b1214;border:1px solid var(--line)}
.who:has(#st-friend:checked) .p-friend,.who:has(#st-email:checked) .p-email,.who:has(#st-link:checked) .p-link{display:block}
.lab{margin:0 0 8px;font-weight:700}
.fcs{display:flex;flex-wrap:wrap;gap:8px;max-height:230px;overflow:auto}
.fc{position:relative;margin:0;display:flex;align-items:center;gap:8px;padding:6px 12px 6px 6px;border-radius:999px;border:1px solid #3b4a4e;background:#101a1c;cursor:pointer;font-weight:700}
.fc input{position:absolute;opacity:0;pointer-events:none}.fc i{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;font:800 .9rem 'Cardbit Outfit',system-ui,sans-serif;font-style:normal}
.fc .dot{width:8px;height:8px;border-radius:50%;background:#3ddc84}
.fc:has(input:checked){border-color:var(--accent);background:#00e6e114;box-shadow:0 0 0 2px #00e6e144}.fc:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.side{position:sticky;top:84px}
.preview{border:1px solid #2b4448;border-radius:16px;padding:14px;background:linear-gradient(180deg,#14201f,#0f1718)}
.pimg{display:grid;place-items:center;padding:8px 0 4px;background:radial-gradient(160px 160px at 50% 55%,#00e6e133,transparent 70%)}
.pimg img{width:150px;height:auto;filter:drop-shadow(0 16px 26px #000c)}
.pmeta{margin:12px 0 0;display:grid;gap:4px}.pmeta div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)}
.pmeta dt{color:var(--muted);font-size:.85rem}.pmeta dd{margin:0;font-weight:700;text-align:right;overflow-wrap:anywhere}
.pmsg{margin:10px 0 0;padding:10px 12px;border-left:3px solid var(--accent);background:#0b1114;border-radius:10px;font-style:italic;color:#e6eeee;overflow-wrap:anywhere}
.btn{display:flex;align-items:center;justify-content:center;gap:6px}.btn[disabled]{background:#2a3639;color:#b6c4c5;cursor:not-allowed}
.btn.ghost{background:transparent;color:var(--accent);border:2px solid var(--accent)}.btn.sm{width:auto;margin:0;padding:8px 14px;font-size:.9rem}
.short{margin:8px 0 0}
.sent{display:grid;grid-template-columns:96px 1fr;gap:16px;align-items:center;margin:20px 0 0;padding:16px;border:1px solid var(--accent);border-radius:16px;background:linear-gradient(135deg,#0d3436,#122428)}
.sent img{width:96px;height:auto;filter:drop-shadow(0 10px 18px #000b)}.sent h2{margin:0 0 4px;font:800 1.5rem 'Cardbit Outfit',system-ui,sans-serif}.sent p{margin:0 0 10px;color:#d3dbe0}
.share{display:grid;gap:8px}.lnk{font-size:.9rem;min-height:40px}.sbtns{display:flex;flex-wrap:wrap;gap:8px}
.mine{margin:26px 0 0;padding:16px;border:1px solid var(--line);border-radius:14px;background:#0d1416aa}
.mine h2{margin:0 0 10px;font:800 1.35rem 'Cardbit Outfit',system-ui,sans-serif}
.mine ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.gp{display:grid;grid-template-columns:54px 1fr auto;gap:12px;align-items:center;padding:10px;border-radius:12px;border:1px solid var(--line);background:#101a1c}
.gp img{width:54px;height:auto}
.gi{display:flex;flex-direction:column;gap:2px;min-width:0}.gi span{color:var(--muted);font-size:.88rem;overflow-wrap:anywhere}.gi .st{color:var(--accent);font-weight:700}
.s-canceled .st,.s-expired .st{color:var(--muted)}
.acts{display:flex;flex-direction:column;gap:8px;align-items:flex-end;max-width:340px}.acts details{width:100%}.acts summary{cursor:pointer;color:var(--accent);font-size:.9rem;text-align:right}.acts .share{margin-top:8px}
@media (max-width:860px){.grid{grid-template-columns:minmax(0,1fr)}.col{min-width:0}.side{position:static}.pks{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){body{padding:12px 12px 40px}.hero .sub{font-size:.95rem;margin:0 auto 4px}.steps{display:none}.grid{margin-top:14px;gap:12px}
  fieldset{padding:12px 12px 14px;margin:0 0 12px}
  .pks{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:8px;margin:0 -12px;padding:4px 12px 8px;scrollbar-width:none}.pks::-webkit-scrollbar{display:none}
  .pk{flex:0 0 108px;scroll-snap-align:start}.pk img{max-width:70px}
  .pimg{display:none}.preview{padding:10px 12px}.pmeta{margin:0}
  body:has(#gpform .ctabar){padding-bottom:calc(var(--cb-tabbar-total,0px) + 120px)}
  #gpform .ctabar{position:fixed;left:0;right:0;bottom:var(--cb-tabbar-total,0px);z-index:860;display:flex;flex-direction:column;gap:8px;padding:12px max(12px,env(safe-area-inset-right)) 30px max(12px,env(safe-area-inset-left));background:linear-gradient(#101619ee,#101619);border-top:1px solid #22343a;box-shadow:0 -12px 24px #0009;box-sizing:border-box}
  body:has(.cb-social-btn) #gpform .ctabar{padding-right:76px}
  #gpform .ctabar .cta{width:100%;margin:0;min-height:50px}
  #gpform .ctabar .fine,#gpform .ctabar .short{margin:0;text-align:center}
  #gpform .ctabar .short:not([hidden]){padding:6px 10px;border-radius:10px;border:1px solid #3b4a4e;background:#0b1214}}
@media (max-width:560px){.to span{padding:10px 8px;justify-content:center;text-align:center}.to b{font-size:.84rem}.to small{display:none}.fcs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.fc{min-width:0;padding:5px 10px 5px 5px}.fc span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.9rem}.fc i{width:26px;height:26px;flex:none}.two{grid-template-columns:1fr}.gp{grid-template-columns:54px 1fr}.acts{grid-column:1/-1;align-items:stretch;max-width:none}.acts summary{text-align:left}.sent{grid-template-columns:64px 1fr;gap:12px}.sent img{width:64px}}
`;

// Copy / Share / Text for every link box on the page (works without it: the link is in a text box).
const SHARE_JS = `<script>
(function(){
  document.querySelectorAll('.share').forEach(function(box){
    var link=box.getAttribute('data-link'),text=box.getAttribute('data-text');
    var sh=box.querySelector('[data-share]');if(sh&&navigator.share){sh.hidden=false;sh.addEventListener('click',function(){navigator.share({title:'A Gift Pack for You',text:text,url:link}).catch(function(){})})}
    var cp=box.querySelector('[data-copy]');if(cp)cp.addEventListener('click',function(){var done=function(){cp.textContent='Copied!';setTimeout(function(){cp.textContent='Copy Link'},1800)};if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(link).then(done,function(){box.querySelector('.lnk').select();document.execCommand('copy');done()})}else{box.querySelector('.lnk').select();document.execCommand('copy');done()}});
  });
  document.querySelectorAll('form[data-confirm]').forEach(function(f){f.addEventListener('submit',function(e){if(!window.confirm(f.getAttribute('data-confirm')))e.preventDefault()})});
})();
</script>`;

// Live preview (works without it: the server checks everything).
const FORM_JS = `<script>
(function(){
  var f=document.getElementById('gpform');if(!f)return;
  var $=function(id){return document.getElementById(id)};
  var fmt=function(n){return Number(n).toLocaleString('en-US')};
  function draw(){
    var p=f.querySelector('input[name=pack]:checked');
    if(p){$('pimg').src=p.getAttribute('data-img');$('pname').textContent=p.getAttribute('data-name');$('price').value=p.getAttribute('data-price');if($('gprice'))$('gprice').textContent=fmt(p.getAttribute('data-price'));
      var b=$('bal');if(b&&$('short')){var need=Number(p.getAttribute('data-price'))-Number(b.getAttribute('data-bal'));$('short').hidden=need<=0;$('shortn').textContent=fmt(Math.max(0,need));if($('go'))$('go').disabled=need>0}}
    var st=(f.querySelector('input[name=send_to]:checked')||{}).value,fr=f.querySelector('input[name=friend]:checked');
    var nm=st==='email'?$('rname'):$('rname2');
    $('pto').textContent=st==='friend'?(fr?fr.getAttribute('data-name'):'Pick a Friend'):(nm.value.trim()||(st==='email'&&$('remail').value.trim())||'Your Friend');
    $('pfrom').textContent=$('fname').value.trim()||'You';
    var m=$('msg').value.trim();$('pmsg').hidden=!m;$('pmsg').textContent=m?'\\u201c'+m+'\\u201d':'';
    $('msgleft').textContent=String(${GIFT_PACK_MESSAGE_MAX}-$('msg').value.length);
  }
  var on=f.querySelector('input[name=pack]:checked');if(on){var row=on.closest('.pks'),pk=on.closest('.pk');if(row.scrollWidth>row.clientWidth)row.scrollLeft=Math.max(0,pk.getBoundingClientRect().left-row.getBoundingClientRect().left+row.scrollLeft-(row.clientWidth-pk.clientWidth)/2)}
  f.addEventListener('input',draw);f.addEventListener('change',draw);
  f.addEventListener('submit',function(){var g=$('go');if(g){setTimeout(function(){g.disabled=true;g.textContent='Sending…'},0)}});
  draw();
})();
</script>`;

const PRIOR_FIELDS = ["pack", "send_to", "friend", "recipient_name", "recipient_name_link", "recipient_email", "from_name", "message"];

export async function loader({ request }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const customer = await currentCustomer(db, request);
  const url = new URL(request.url);
  const sentId = url.searchParams.get("sent");
  const sent = sentId && customer ? await db.sitePackGift.findFirst({ where: { id: sentId, buyerId: customer.id } }) : null;
  return htmlResponse(await page(customer, { pick: url.searchParams.get("pack"), to: url.searchParams.get("to"), sent }));
}

export async function action({ request }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(PATH)}` } });
  const fd = await request.formData();
  const prior = Object.fromEntries(PRIOR_FIELDS.map((k) => [k, String(fd.get(k) ?? "")]));
  const fail = async (error: string, status = 400) => htmlResponse(await page(customer, { flash: { error }, prior }), status);
  try {
    if (fd.get("op") === "cancel") {
      const r = await cancelPackGift(db, customer.id, String(fd.get("id") ?? ""));
      return htmlResponse(await page(customer, { flash: { ok: `Gift Canceled. ${fmt(r.returnedBits)} Cardbits Are Back in Your Balance.` } }));
    }
    if (fd.get("op") !== "send") return fail("Choose an Option.");
    await assertRate(customer.id, "open");
    const input = parsePackGiftForm(fd);
    const { gift, replay } = await sendPackGift(db, customer, input);
    if (!replay && (gift.recipientEmail || gift.recipientId)) await deliverPackGift(db, gift.id, siteOrigin(), packGiftMailer()).catch((e) => console.error("[pack-gifts] email failed", (e as Error).message));
    if (!replay) console.info("[pack-gifts] sent");
    return new Response(null, { status: 303, headers: { Location: `${PATH}?sent=${encodeURIComponent(gift.id)}` } });
  } catch (e) {
    if (e instanceof PackGiftError) return fail(e.message, e.status);
    if (e instanceof GuardRefused) return fail(e.message, e.status);
    throw e;
  }
}
