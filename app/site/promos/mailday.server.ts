/**
 * cardbit.com/mailday (Trevor, Dec 8 2026): "incentivize people to send us a picture of their hits that they shipped and
 * give them X cardbits". Printed on the card that goes in every cardbit.com shipment (QR -> /mailday).
 *
 * Emailed photos are handled automatically since Dec 15 2026 (mailday-auto.server.ts: match, pay once, post on /hits,
 * reply). Instagram/Facebook photos and anything the automatic check can't match stay by hand: staff match it to a
 * delivered shipment and credit MAILDAY_BITS promotional Bonus Cardbits with Adjust Balance.
 * The reward is for the photo only and is never tied to a review (Trustpilot rules).
 */
import { STYLES } from "../shell.server";
import { fastUrl } from "../fast-assets";
import { page, siteFooter, siteHeader, walletScript } from "../pages.server";

import { MAILDAY_BITS, MAILDAY_DAYS } from "./mailday";
export { MAILDAY_BITS, MAILDAY_DAYS };
const n = (v: number) => v.toLocaleString("en-US");
const MAILTO = "mailto:support@cardbit.com?subject=Mail%20Day%20Photo";

const CSS = `
#cardbit-store .cbmd{--cy:#00e6e1;max-width:980px;margin:0 auto;padding:clamp(24px,4vw,48px) clamp(16px,3vw,28px) 56px;color:#f6faf9}
#cardbit-store .cbmd :is(h1,h2,h3){font-family:var(--cb-display,'Cardbit Outfit',sans-serif);font-weight:800;letter-spacing:-.015em;margin:0}
#cardbit-store .cbmd p{margin:0}
#cardbit-store .cbmd-hero{display:grid;grid-template-columns:auto 1fr;gap:clamp(18px,3vw,40px);align-items:center}
#cardbit-store .cbmd-hero img{width:clamp(110px,16vw,180px);height:auto;filter:drop-shadow(0 18px 30px rgba(0,230,225,.28))}
#cardbit-store .cbmd-kick{display:inline-block;padding:6px 12px;border-radius:999px;font:800 11.5px/1 var(--cb-display,'Cardbit Outfit',sans-serif);letter-spacing:.12em;text-transform:uppercase;color:#9ff6f3;background:rgba(0,230,225,.08);border:1px solid rgba(0,230,225,.3)}
#cardbit-store .cbmd-hero h1{font-size:clamp(32px,4.6vw,54px);line-height:1.02;margin:10px 0 12px}
#cardbit-store .cbmd-hero h1 em{font-style:normal;color:var(--cy)}
#cardbit-store .cbmd-lede{font-size:clamp(15px,1.3vw,18px);line-height:1.5;color:#c8d4d5;max-width:58ch}
#cardbit-store .cbmd-amt{display:inline-flex;align-items:baseline;gap:8px;margin-top:16px;font:800 clamp(26px,3vw,34px)/1 var(--cb-display,'Cardbit Outfit',sans-serif);color:var(--cy)}
#cardbit-store .cbmd-amt small{font-size:15px;color:#dfe8e8}
#cardbit-store .cbmd-steps{list-style:none;margin:clamp(28px,4vw,44px) 0 0;padding:0;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;counter-reset:md}
#cardbit-store .cbmd-steps li{counter-increment:md;background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.025));border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:18px}
#cardbit-store .cbmd-steps li::before{content:counter(md);display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;border:2px solid var(--cy);color:var(--cy);font:800 15px/1 var(--cb-display,'Cardbit Outfit',sans-serif);margin-bottom:10px}
#cardbit-store .cbmd-steps h2{font-size:19px;margin-bottom:6px}
#cardbit-store .cbmd-steps p{font-size:15px;line-height:1.5;color:#c8d4d5}
#cardbit-store .cbmd-steps a{color:var(--cy)}
#cardbit-store .cbmd-cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
#cardbit-store .cbmd-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:11px 20px;border-radius:12px;font:800 15.5px/1.1 var(--cb-display,'Cardbit Outfit',sans-serif);text-decoration:none;color:#f6faf9;background:#1a2427;border:1px solid #344145}
#cardbit-store .cbmd-btn--cy{background:var(--cy);border-color:var(--cy);color:#06201f}
#cardbit-store .cbmd :is(a,button):focus-visible{outline:2px solid #4dfdff;outline-offset:3px}
#cardbit-store .cbmd-know{margin-top:clamp(28px,4vw,44px);border-top:1px solid rgba(255,255,255,.12);padding-top:20px}
#cardbit-store .cbmd-know h2{font-size:20px;margin-bottom:10px}
#cardbit-store .cbmd-know ul{margin:0;padding-left:18px;color:#c8d4d5;font-size:14.5px;line-height:1.55}
#cardbit-store .cbmd-know a{color:var(--cy)}
@media (max-width:720px){#cardbit-store .cbmd-hero{grid-template-columns:1fr;text-align:center;justify-items:center}#cardbit-store .cbmd-steps{grid-template-columns:1fr}#cardbit-store .cbmd-cta{justify-content:center}}
`;

export function maildayPage(): string {
  const body = `<div id="cardbit-store" data-mode="site" class="cb-standalone">${siteHeader("mailday")}
<style>${CSS}</style>
<main id="cbp-main" class="cbmd" tabindex="-1">
  <section class="cbmd-hero" aria-labelledby="cbmd-h1">
    <img src="${fastUrl("latch-cheer.webp")}" alt="" width="180" height="190">
    <div>
      <p class="cbmd-kick">Mail Day Reward</p>
      <h1 id="cbmd-h1">Show Us <em>Your Hit</em></h1>
      <p class="cbmd-lede">Got your Cardbit package? Send us a photo of the cards inside and we'll add Bonus Cardbits to your account. One reward for every shipment.</p>
      <p class="cbmd-amt">+${n(MAILDAY_BITS)} <small>Bonus Cardbits</small></p>
    </div>
  </section>
  <ol class="cbmd-steps">
    <li><h2>Snap a Photo</h2><p>Take a clear photo of just the cards from your shipment. Leave your packing slip, shipping label and anything with your name, address or other personal info out of the shot.</p></li>
    <li><h2>Send It to Us</h2><p>Email it to <a href="${MAILTO}">support@cardbit.com</a> from the email on your Cardbit account. Or post it on Instagram or Facebook, tag <b>@cardbitshop</b> and message us your Cardbit username.</p></li>
    <li><h2>Get Your Cardbits</h2><p>We match the photo to your shipment, add ${n(MAILDAY_BITS)} Bonus Cardbits to your balance and post your hit on <a href="/hits">Shipped Hits</a>. Emailed photos usually take just a few minutes.</p></li>
  </ol>
  <div class="cbmd-cta"><a class="cbmd-btn cbmd-btn--cy" href="${MAILTO}">Email Your Photo</a><a class="cbmd-btn" href="https://www.instagram.com/cardbitshop" target="_blank" rel="noopener">Instagram @cardbitshop</a><a class="cbmd-btn" href="/hits">See Shipped Hits</a></div>
  <div class="cbmd-know"><h2>Good to Know</h2><ul>
    <li>One reward per shipment, for shipments delivered in the last ${MAILDAY_DAYS} days. The photo has to show cards from that shipment.</li>
    <li>Send it from the email on the account that requested the shipment. Every photo is checked against your shipment before Cardbits are added. If we can't match it right away, a teammate checks it, usually within 2 business days.</li>
    <li>By sending a photo, you give Cardbit the right to publish it on our website (including <a href="/hits">Shipped Hits</a>), in emails and on social media with your Cardbit username, and you confirm it&rsquo;s your photo to share. Please don&rsquo;t include your packing slip, address or other personal info. If any shows up, we blur or crop it out before posting.</li>
    <li>The reward is for your photo only. It's never tied to leaving a review.</li>
    <li>Bonus Cardbits have no cash value. <a href="/policies#mail-day">Mail Day Terms</a></li>
  </ul></div>
</main>
${siteFooter()}</div>${walletScript}`;
  return page("Mail Day Reward", `Send us a photo of the cards from your Cardbit shipment and get ${n(MAILDAY_BITS)} Bonus Cardbits.`, body, STYLES, "/mailday");
}
