// Staff previews end by themselves (Trevor, Dec 24 2026, after trying the free pack sample: "Can you fix my account to go back
// to normal"). A preview from /new-buyer-offers lives in the tab it was opened in: a new tab, or the site opened again later,
// is the normal site. While one is on, a strip at the top of every page says so and ends it with one tap.
const PARAM = "staff-preview";
const COOKIES = ["cb_offer", "cb_first", "cb_adp"]; // buyer-offers.ts, first-visit.ts, ad-pack.ts
/** The longest a preview lasts, even in a tab that stays open. */
export const PREVIEW_SECONDS = 3600;

/** Marks the page a preview starts on, so that tab keeps it. */
export const previewLink = (to: string) => `${to}${to.includes("?") ? "&" : "?"}${PARAM}=1`;

/** Goes in <head> ahead of everything that reads these cookies. */
export function staffPreviewTag() {
  return (
    `<script>(function(){var d=document,q=location.search,mark=/[?&]${PARAM}=1(?=&|$)/,on="1";` +
    `if(!/(?:^|;\\s*)(?:${COOKIES.join("|")})=[^;\\s]/.test(d.cookie))return;` +
    `try{if(mark.test(q)||location.pathname==="/new-buyer-offers")sessionStorage.setItem("cb-preview","1");on=sessionStorage.getItem("cb-preview")}catch(e){}` +
    `if(mark.test(q))history.replaceState(history.state,"",location.pathname+q.replace(mark,"").replace(/^&/,"?")+location.hash);` +
    `if(!on){${JSON.stringify(COOKIES)}.forEach(function(c){d.cookie=c+"=; path=/; max-age=0; samesite=lax; secure"});try{sessionStorage.removeItem("cbStoreSnap")}catch(e){}return}` +
    `d.addEventListener("DOMContentLoaded",function(){var a=d.createElement("a");a.href="/new-buyer-offers?stop=1";a.textContent="Staff Preview. Tap Here to End It.";a.style.cssText="display:block;padding:9px 12px;background:#00e6e1;color:#041012;font:700 14px/1.2 system-ui,sans-serif;text-align:center;text-decoration:none";d.body.prepend(a)})})()</script>`
  );
}
