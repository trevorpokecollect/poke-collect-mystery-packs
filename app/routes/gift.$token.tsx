// Gift Packs (Trevor, Dec 12 2026): cardbit.com/gift/<token>, the friend's side. Shows who sent which pack and their
// note; signed out, it asks them to create a free account or sign in and brings them straight back; signed in, Open My
// Gift Pack opens it from the live pool and plays the normal reveal. If the gifted pack sold out or ended, they pick
// another pack at or under the gift's price. Rules: app/site/promos/pack-gifts.server.ts. 404 unless CARDBIT_SITE=on.
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { clientIp, currentCustomer } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { appNavTags, passTag } from "../site/shell.server";
import { siteChromeHead, siteFooter, siteHeader, walletScript } from "../site/pages.server";
import { GuardRefused, assertRate } from "../site/core/guard.server";
import { confirmSiteAge, siteAgeConfirmed } from "../site/core/age.server";
import { fastUrl } from "../site/fast-assets";
import { RegionBlocked, assertWelcomeRegion, geoLookupFor } from "../site/region.server";
import { gateApi, gatePage } from "../site/waitlist/gate.server";
import { packSlug } from "../site/seo-content.server";
import { claimReferral, referralCode } from "../site/engage/referrals.server";
import { giftPackName } from "../site/promos/pack-gift-mail.server";
import { PackGiftError, giftSwapChoices, giftedPackOpen, isGiftToken, openPackGift, previewPackGift } from "../site/promos/pack-gifts.server";

const on = () => process.env.CARDBIT_SITE === "on";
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
const shell = (inner: string) =>
  simplePage("A Gift Pack for You", `<style>${CSS}</style>${inner}${walletScript}`, siteChromeHead() + appNavTags() + passTag(), { chrome: siteHeader(""), footer: siteFooter() });

async function view(token: string, customer: Customer | null, error?: string) {
  const found = await previewPackGift(db, token);
  if (!found) return null;
  const { gift: g } = found;
  const titles = new Map((await db.sitePack.findMany({ select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  const nameOf = (id: string) => giftPackName(id, titles.get(id) ?? id);
  const name = nameOf(g.packId);
  const self = `/gift/${g.token}`;
  const err = error ? `<p class="err" role="alert">${esc(error)}</p>` : "";
  const note = g.message ? `<blockquote class="gmsg">“${esc(g.message)}”<cite>${esc(g.fromName)}</cite></blockquote>` : "";
  const head = (art: string, h: string, sub: string) =>
    `<div class="gift"><div class="gstage"><img src="${esc(thumb(art))}" alt="${esc(nameOf(art))}" width="240" height="434"></div>
     <div class="gcopy"><p class="kicker">Gift Pack</p><h1>${h}</h1><p class="sub">${sub}</p>${note}${err}`;
  const tail = `</div></div>`;

  if (g.status === "OPENED") {
    if (customer && g.claimedBy === customer.id && g.openingId)
      return shell(head(g.openedPackId ?? g.packId, "You Opened This Gift", `Your cards from ${esc(g.fromName)} are in your Vault.`) + `<a class="btn" href="/openings/${esc(g.openingId)}/reveal">See My Cards</a><a class="btn ghost" href="/vault">Go to My Vault</a>` + tail);
    return shell(head(g.packId, "This Gift Was Already Opened", "Each gift link opens one pack, and this one has been used.") + `<a class="btn" href="/packs">Browse Packs</a>` + tail);
  }
  if (g.status !== "ACTIVE" || g.expiresAt <= new Date())
    return shell(head(g.packId, g.status === "CANCELED" ? "This Gift Was Canceled" : "This Gift Expired", g.status === "CANCELED" ? `${esc(g.fromName)} canceled this gift.` : `Gifts can be opened for 30 days. This one wasn't, so the Cardbits went back to ${esc(g.fromName)}.`) + `<a class="btn" href="/packs">Browse Packs</a>` + tail);

  const title = `${esc(g.fromName)} Sent You a ${esc(name)}!`;
  const sub = `It's already paid for. Open it to see which real Pokémon ${g.packId === "prism" ? "cards" : "card"} you get, then keep ${g.packId === "prism" ? "them" : "it"} in your Vault, sell ${g.packId === "prism" ? "them" : "it"} back for Cardbits, or have ${g.packId === "prism" ? "them" : "it"} shipped to you.`;
  // Sent to a Cardbit friend (Dec 13 2026): only that account can open it.
  if (g.recipientId && !customer) {
    const back = encodeURIComponent(self);
    return shell(head(g.packId, `${esc(g.fromName)} Sent ${esc(g.recipientName ?? "a Friend")} a ${esc(name)}!`, `This gift is waiting in ${esc(g.recipientName ?? "your friend")}'s account. Sign in to open it.`) + `<a class="btn" href="/sign-in?return_to=${back}">Sign In to Open It</a>` + tail);
  }
  if (g.recipientId && customer && customer.id !== g.recipientId && customer.id !== g.buyerId)
    return shell(head(g.packId, `This Gift Is for ${esc(g.recipientName ?? "Another Collector")}`, "Only their account can open it. Signed in on the wrong account? Sign out and sign in as them.") + `<a class="btn" href="/packs">Browse Packs</a>` + tail);
  if (!customer) {
    const back = encodeURIComponent(self);
    return shell(
      head(g.packId, title, sub) +
        `<a class="btn" href="/sign-in?return_to=${back}">Create a Free Account to Open It</a><a class="btn ghost" href="/sign-in?return_to=${back}">I Already Have an Account</a>
         <p class="fine">Cardbit is for collectors 18 and older in the US (not available in HI, ID, NV, UT or WA). Open by ${esc(g.expiresAt.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" }))}.</p>` +
        tail,
    );
  }
  if (customer.id === g.buyerId)
    return shell(head(g.packId, g.recipientId ? `You Sent This to ${esc(g.recipientName ?? "a Friend")}` : "This Is Your Gift Link", g.recipientId ? "It's waiting in their account, and only they can open it. You can see its status on My Gift Packs." : "Send it to your friend so they can open the pack. You can see its status on My Gift Packs.") + `<a class="btn" href="/gift-packs#mine">My Gift Packs</a>` + tail);

  const ageOk = !!(await siteAgeConfirmed(db, customer.id));
  const age = ageOk ? "" : `<label class="check"><input type="checkbox" name="age" value="yes" required> I'm 18 or Older</label>`;
  if (await giftedPackOpen(db, g.packId))
    return shell(
      head(g.packId, title, sub) +
        `<form method="post" class="open">${age}<button class="btn big">Open My Gift Pack</button></form>
         <p class="fine">Drawn from the live pool when you open it, with the same odds as any ${esc(name)}. <a href="/policies#gift-packs">Gift Pack Terms</a></p>` +
        tail,
    );
  const choices = await giftSwapChoices(db, g.priceBits);
  if (!choices.length)
    return shell(head(g.packId, title, `The ${esc(name)} is sold out right now. Check back after the next restock; your gift stays ready until ${esc(g.expiresAt.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" }))}.`) + tail);
  const opts = choices
    .map((p, i) => `<label class="pk"><input type="radio" name="choice" value="${esc(p.id)}"${i === 0 ? " checked" : ""}><img src="${esc(thumb(p.id))}" alt="" width="80" height="145" loading="lazy"><span class="pn">${esc(nameOf(p.id))}</span></label>`)
    .join("");
  return shell(
    head(g.packId, title, `The ${esc(name)} sold out before you got here, so pick any of these packs instead. It's still free for you.`) +
      `<form method="post" class="open"><div class="pks" role="radiogroup" aria-label="Pick a Pack">${opts}</div>${age}<button class="btn big">Open This Pack</button></form>` +
      tail,
  );
}

const CSS = `
body{place-items:start center;padding:24px 16px 48px}
main{max-width:860px;background:radial-gradient(600px 300px at 30% -40px,#00e6e126,transparent 70%),linear-gradient(180deg,#172326 0%,var(--panel) 260px)}
.gift{display:grid;grid-template-columns:minmax(0,300px) minmax(0,1fr);gap:28px;align-items:center}
.gstage{display:grid;place-items:center;padding:10px 0;background:radial-gradient(200px 220px at 50% 55%,#00e6e140,transparent 70%)}
.gstage img{width:100%;max-width:240px;height:auto;filter:drop-shadow(0 22px 34px #000c);animation:gfloat 4s ease-in-out infinite}
@keyframes gfloat{50%{transform:translateY(-8px) rotate(-1.5deg)}}
.kicker{display:inline-block;margin:0 0 8px;padding:4px 12px;border-radius:999px;border:1px solid #00e6e166;background:#00e6e114;color:var(--accent);font:800 .75rem 'Cardbit Outfit',system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
.gcopy h1{text-align:left;font-size:clamp(1.7rem,5vw,2.4rem);margin:0 0 8px}.gcopy p.sub{text-align:left;margin:0 0 14px}
.gmsg{margin:0 0 14px;padding:12px 14px;border-left:3px solid var(--accent);background:#0b1114;border-radius:10px;font-style:italic;overflow-wrap:anywhere}.gmsg cite{display:block;margin-top:6px;font:800 .9rem 'Cardbit Outfit',system-ui,sans-serif;font-style:normal}
.btn.ghost{background:transparent;color:var(--accent);border:2px solid var(--accent);margin-top:10px}.btn.big{font-size:1.15rem;padding:15px}
.fine{text-align:left;margin-top:12px}
.check{display:flex;gap:10px;align-items:center;font-weight:700;margin:4px 0 0}.check input{width:20px;height:20px;min-height:0;accent-color:#00e6e1}
.pks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0 0 6px}
.pk{position:relative;margin:0;display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;border-radius:12px;border:1px solid #3b4a4e;background:#101a1c;cursor:pointer;text-align:center}
.pk img{width:100%;max-width:70px;height:auto}.pk input{position:absolute;opacity:0;pointer-events:none}.pn{font:800 .82rem/1.15 'Cardbit Outfit',system-ui,sans-serif}
.pk:has(input:checked){border-color:var(--accent);background:#00e6e114;box-shadow:0 0 0 2px #00e6e144}.pk:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:640px){body{padding:12px 12px 40px}.gift{grid-template-columns:1fr;gap:2px;text-align:center}.gstage{padding:2px 0}.gstage img{max-width:104px}.kicker{margin:0 0 6px}.gcopy h1{font-size:1.55rem;margin:0 0 6px}.gcopy p.sub{font-size:.95rem;margin:0 0 10px}.gmsg{margin:0 0 10px;padding:9px 12px}.btn.big{padding:13px}.gcopy h1,.gcopy p.sub,.fine{text-align:center}.pks{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -12px 6px;padding:2px 12px 6px}.pk{flex:0 0 96px;scroll-snap-align:start}}
@media (prefers-reduced-motion:reduce){.gstage img{animation:none}}
`;

const notFound = () =>
  htmlResponse(simplePage("Gift Not Found", `<h1>Gift Not Found</h1><p class="sub">This gift link isn't valid. Check that you copied the whole link.</p><a class="btn" href="/packs">Browse Packs</a>`, "", { back: "/" }), 404);

export async function loader({ request, params }: LoaderFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gatePage(request); if (gated) return gated; }
  const token = String(params.token ?? "").toUpperCase();
  if (!isGiftToken(token)) return notFound();
  const customer = await currentCustomer(db, request);
  const html = await view(token, customer);
  return html ? htmlResponse(html) : notFound();
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (!on()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const token = String(params.token ?? "").toUpperCase();
  if (!isGiftToken(token)) return notFound();
  const customer = await currentCustomer(db, request);
  if (!customer) return new Response(null, { status: 303, headers: { Location: `/sign-in?return_to=${encodeURIComponent(`/gift/${token}`)}` } });
  const fd = await request.formData();
  const fail = async (error: string, status = 400) => {
    const html = await view(token, customer, error);
    return html ? htmlResponse(html, status) : notFound();
  };
  try {
    await assertRate(customer.id, "open");
    if (fd.get("age") === "yes") await confirmSiteAge(db, customer.id, "prompt");
    // Same state check as the free Welcome Pack: the friend didn't pay, so where they are is what counts.
    await assertWelcomeRegion(clientIp(request), geoLookupFor(customer.email));
    const g = await db.sitePackGift.findUnique({ where: { token }, select: { buyerId: true, status: true } });
    // The sender's invite code rides along: a new friend who later tops up $20+ is a normal referral (all checks apply).
    if (g && g.status === "ACTIVE" && g.buyerId !== customer.id)
      await claimReferral(db, customer, await referralCode(db, g.buyerId)).catch(() => null);
    const choice = String(fd.get("choice") ?? "") || null;
    const r = await openPackGift(db, customer, token, choice);
    if (!r.replay) console.info("[pack-gifts] opened");
    return new Response(null, { status: 303, headers: { Location: `/openings/${encodeURIComponent(r.openingId)}/reveal` } });
  } catch (e) {
    if (e instanceof PackGiftError) return fail(e.message, e.code === "gift_pack_gone" ? 409 : e.status);
    if (e instanceof GuardRefused) return fail(e.message, e.status);
    if (e instanceof RegionBlocked) return fail(e.message, 403);
    throw e;
  }
}
