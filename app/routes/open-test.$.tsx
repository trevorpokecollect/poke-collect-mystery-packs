// cardbit.com/open-test: which links really leave Facebook's and Instagram's own browsers on this phone (Trevor, Dec 24 2026: "could
// we get it to where on Facebook, the new free pack page takes you to chrome or safari", "What about chrome users on iPhone").
// Only a real phone can tell, and Meta changes it, so this stays here to check again. Each button tries one way, and the page it
// lands on says which browser opened. The request log shows the same thing. Nothing links here, and it reads and saves nothing.
import type { LoaderFunctionArgs } from "react-router";
import { siteOrigin } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";
import { awayLink } from "../site/promos/app-chrome";

const WAYS = { 1: "Safari", 2: "Safari, Another Way", 3: "Your Default Browser", 4: "Chrome" } as const;

function browserName(ua: string) {
  if (/Instagram/.test(ua)) return "Instagram";
  if (/Messenger/.test(ua)) return "Messenger";
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return "Facebook";
  return /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox/.test(ua) ? "Firefox" : /EdgiOS|Edg/.test(ua) ? "Edge" : /Safari\//.test(ua) ? "Safari" : "Another App";
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const ua = request.headers.get("user-agent") ?? "", here = browserName(ua), inside = ["Instagram", "Messenger", "Facebook"].includes(here);
  const way = params["*"] ?? "";
  const head = `<style>ol{margin:0;padding:0;list-style:none}li+li{margin-top:12px}li .btn{margin-top:0}li p{margin:6px 0 0;color:var(--muted);font-size:.9rem;text-align:center}</style>`;
  if (way in WAYS)
    return htmlResponse(simplePage("Browser Test", `<h1>${inside ? `Still Inside ${here}` : `It Opened in ${here}`}</h1><p class="sub">Button ${way} ${inside ? "Didn’t Leave the App." : "Worked."} Go Back to the Test Page and Try the Next One.</p>${inside ? `<a class="btn" href="/open-test">Back to the Test Page</a>` : ""}`, head, { back: false }));
  if (way) return new Response("Not found", { status: 404 });
  const to = (n: number) => `${siteOrigin()}/open-test/${n}`, apple = /iPhone|iPad|iPod/.test(ua);
  const button = (n: keyof typeof WAYS, link: string, note = "", attr = "") => `<li><a class="btn" href="${esc(link)}"${attr}>${n}. Open ${WAYS[n]}</a>${note ? `<p>${note}</p>` : ""}</li>`;
  const ways = apple
    ? [
        button(1, awayLink("safari", to(1))),
        button(2, awayLink("safari", to(2)), "", ` onclick="window.open(this.href,'_blank');return false"`),
        here === "Instagram" ? button(3, awayLink("browser", to(3))) : "",
        button(4, to(4).replace(/^https?/, (s) => (s === "https" ? "googlechromes" : "googlechrome")), "Works Only if Chrome Is on This iPhone."),
      ]
    : [button(4, awayLink("chrome", to(4)))];
  return htmlResponse(simplePage("Browser Test",
    `<h1>Which Browser Opens?</h1><p class="sub">You’re in ${here} Now. ${inside ? "Tap Each Button, Say Yes if the App Asks, Then Come Back Here for the Next One." : "Open This Page From Inside the Facebook or Instagram App to Test It."}</p><ol>${ways.join("")}</ol>
     <p class="fine">Nothing Here Changes Your Account. <a href="/?free-pack-page=1">See the Free Pack Page</a></p>`, head, { back: false }));
}
