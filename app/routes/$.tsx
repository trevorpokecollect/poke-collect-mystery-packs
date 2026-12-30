/**
 * Cardbit standalone site: storefront pages (packs, shop, vault, account, Cardbits, How It Works…).
 * Only active when CARDBIT_SITE=on (the `site` Railway environment). Off everywhere else, so the
 * Shopify app and production are unchanged. Named routes (/app, /auth, /api, /proxy…) win over this splat.
 */
import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { SITE_ENABLED, htmlResponse, notFound, storefrontShell } from "../site/shell.server";
import { shareFor } from "../site/share.server";
import { bindersOn } from "../site/engage/social/flags";
import { isPublicPath } from "../site/seo.server";
import { gatePage } from "../site/waitlist/gate.server";
import { linksResponse } from "../site/waitlist/links.server";
import { endedPackTitle } from "../site/ended-pack.server";
import { pageSeo, seoBlock } from "../site/seo-content.server";
import db from "../db.server";

// First path segment -> page title before the client app takes over.
const PAGES: Record<string, string> = {
  packs: "Shop Packs",
  chase: "Chase",
  card: "Card", // readable card links (U12): /card/<set>-<name>-<number>-<finish>
  shop: "Shop Singles",
  "ship-together": "Ship Together",
  account: "My Account",
  orders: "My Orders",
  shipments: "Shipments",
  vault: "My Vault",
  binder: "My Vault",
  openings: "Saved Pack Opening",
  rip: "Pack Openings", // back-to-back openings (cardbit-site-multi.js): a refresh keeps the place
  cardbits: "My Cardbits",
  help: "How It Works",
  demo: "Demo Opening",
  open: "Demo Opening",
  welcome: "Welcome Rewards",
  "collector-profiles": "Collector Profile",
  latch: "Pack Opening",
};

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  if (!SITE_ENABLED()) return notFound();
  const path = (params["*"] ?? "").replace(/\/+$/, "");
  const base = path.split("/")[0];
  if (base === "how-it-works") throw redirect("/help");
  // Common addresses people type (launch polish, Dec 3 2026).
  const common = COMMON_PATHS[path.toLowerCase()];
  if (common) throw redirect(common);
  // Old Shopify cardbit.com paths (cutover): permanent redirects to their new homes.
  const legacy = legacyRedirect(path);
  if (legacy) return new Response(null, { status: 301, headers: { Location: legacy } });
  if (path === "links") return linksResponse(); // Instagram bio links: open to everyone, even in coming-soon mode
  { const gated = gatePage(request); if (gated) return gated; }
  // The Card Shop's list became "Buy From Cardbit" in the Trade Market (Trevor, Dec 30 2026). A single's own page stays at
  // /shop/<id>. 302, not 301: browsers keep a 301, which would make this hard to undo.
  if (path === "shop" && bindersOn()) throw redirect(SHOP_HOME);
  const title = PAGES[base];
  if (!title) return htmlResponse(storefrontShell({ title: "Page Not Found · cardbit", data: { "data-not-found": "1" } }), 404);
  void request;
  // A pack that ended (Dec 11 2026): the page says so instead of "Page Unavailable"; it is no longer for sale, so not indexed.
  const parts = path.split("/");
  const ended = base === "packs" && parts[1] && parts[1] !== "compare" ? await endedPackTitle(db, parts[1]).catch(() => null) : null;
  if (ended) return htmlResponse(storefrontShell({ title: `${ended} · cardbit`, data: { "data-pack-ended": ended, "data-pack-ended-id": parts[1] } }));
  const indexPath = isPublicPath(path) ? "/" + path : undefined;
  // Search-readable content + pack page titles (Dec 11 2026, seo-content.server.ts); public pages only.
  const seo = indexPath ? await pageSeo(db, path) : { html: "" };
  const pageTitle = seo.title ?? `${title} · cardbit`;
  const share = shareFor(path, pageTitle);
  return htmlResponse(storefrontShell({ title: pageTitle, share: seo.description ? { ...share, description: seo.description } : share, indexPath, seo: seoBlock(seo.html) }));
};

/** Where the old Card Shop list lives now. */
export const SHOP_HOME = "/trade#buy-from-cardbit";

/** Everyday addresses that aren't pages of their own. Exported for tests. */
export const COMMON_PATHS: Record<string, string> = {
  terms: "/policies#terms", "terms-of-service": "/policies#terms", tos: "/policies#terms",
  privacy: "/policies#privacy-policy", "privacy-policy": "/policies#privacy-policy",
  refund: "/policies#refund-policy", refunds: "/policies#refund-policy", "refund-policy": "/policies#refund-policy",
  shipping: "/policies#shipping-policy", "shipping-policy": "/policies#shipping-policy",
  contact: "/policies#contact", "contact-us": "/policies#contact", support: "/policies#contact",
  faq: "/help", faqs: "/help", rules: "/official-rules", login: "/sign-in", signin: "/sign-in", "sign-up": "/sign-in", signup: "/sign-in",
  spin: "/rewards", spins: "/rewards", "daily-spin": "/rewards", "spark-shop": "/sparks",
};

/** Shopify-era cardbit.com paths → new site paths. Exported for tests. */
export function legacyRedirect(path: string): string | null {
  const [base, rest = ""] = [path.split("/")[0], path.split("/").slice(1).join("/")];
  if (base === "pages") {
    if (rest === "how-it-works") return "/help";
    if (rest === "official-rules") return "/official-rules";
    if (/^(policies|terms|privacy|refund|shipping)/.test(rest)) return "/policies";
    return "/";
  }
  if (base === "policies") return "/policies";
  if (base === "collections") return /pack/.test(rest) ? "/packs" : "/shop";
  if (base === "products") return /top-?up|cardbits/.test(rest) ? "/cardbits" : "/packs";
  if (base === "cart" || base === "checkout" || base === "checkouts") return "/cardbits";
  if (base === "account" && /^(login|register)/.test(rest)) return "/sign-in";
  if (base === "search") return "/shop";
  return null;
}
