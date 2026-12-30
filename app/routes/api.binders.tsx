// GET/POST /api/binders: showcase binders + Trade Matches (Dec 12 2026). Rules: app/site/engage/social/binders.server.ts.
//   GET                 -> { binders, vault, settings, limits }   (my binders, every one, plus my vault cards)
//   GET ?matches=1      -> { matches, paid, wants, hasTradeBinder, counts }
//   GET ?search=q | ?key=<Want List key> -> { query, results:[collector + cards + tradeWith], paid }  (Dec 13 2026)
//   GET ?market=1       -> Trade Market (Dec 13 2026): { signedIn, paid, collectors, cards } — signed out too (public profiles)
//   GET ?lite=1&ids=a,b -> { binders:[{id,title,theme,forTrade,public,count,cover}], inBinder, profile, limits }
//                          (the Add to Binder sheet on My Vault and pack results; POST with lite:true answers the same)
//   POST {action:"create", title, theme, forTrade, public}
//   POST {action:"update", id, title?, theme?, forTrade?, public?}  POST {action:"delete", id}
//   POST {action:"add", id, copyIds}  POST {action:"remove", copyIds}  POST {action:"order", id, copyIds}
//   POST {action:"settings", wantsShared}
//   Looking For posts (Dec 13 2026): GET ?market=1 also returns posts and shop (Cardbit's own singles); POST {action:"post-create", keys, note}
//   POST {action:"post-close", id}  (each answers with the fresh market)
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { bindersOn } from "../site/engage/social/flags";
import { cardbitSingles } from "../site/store/cardbit-singles.server";
import { SocialError } from "../site/engage/social/friends.server";
import { closePost, createPost, marketPosts } from "../site/engage/social/trade-posts.server";
import { binderAction, binderSummary, myBinders, searchTradeBinders, tradeMarket, tradeMatches } from "../site/engage/social/binders.server";

const fail = (e: unknown) => {
  if (e instanceof SocialError) return json({ error: e.message, code: e.code }, e.status);
  throw e;
};

// needUsername false = read-only lookups (Up For Trade on card pages, Dec 14 2026): members who haven't picked a username yet still see them.
async function who(request: Request, needUsername = true) {
  const c = await currentCustomer(db, request);
  if (!c) return { res: json({ error: "Sign In to use binders.", code: "sign_in" }, 401) };
  if (c.closedAt || c.frozenAt) return { res: json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "on_hold" }, 403) };
  if (needUsername && !c.username) return { res: json({ error: "Pick a username first.", code: "username" }, 403) };
  return { c };
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!bindersOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (new URL(request.url).searchParams.get("market")) {
    // Browsing the Trade Market needs no account; a signed-in viewer's own cards are left out and Want List cards marked.
    const v = await currentCustomer(db, request);
    const ok = v && !v.closedAt && !v.frozenAt ? v.id : null;
    // shop: the singles Cardbit itself sells (Dec 30 2026, was the Card Shop page). A failed read only hides that section.
    const [market, posts, shop] = await Promise.all([tradeMarket(db, ok), marketPosts(db, ok), cardbitSingles(db).catch(() => [])]);
    return json({ ...market, posts, shop });
  }
  const q = new URL(request.url).searchParams;
  const lookup = q.has("search") || q.has("key");
  if (lookup && !(await currentCustomer(db, request))) {
    // Card pages ask on every visit; a signed-out visitor gets a quiet empty answer instead of a 401 in the console.
    return json({ query: String(q.get("search") ?? ""), results: [], paid: false, signedIn: false });
  }
  const { c, res } = await who(request, !lookup);
  if (!c) return res;
  try {
    if (lookup) return json(await searchTradeBinders(db, c.id, { q: q.get("search"), key: q.get("key") }));
    if (q.get("lite")) return json(await binderSummary(db, c.id, String(q.get("ids") ?? "").split(",").filter(Boolean)));
    return json(q.get("matches") ? await tradeMatches(db, c.id) : await myBinders(db, c.id));
  } catch (e) {
    return fail(e);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (!bindersOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const { c, res } = await who(request);
  if (!c) return res;
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    if (b.action === "post-create" || b.action === "post-close") {
      if (b.action === "post-create") await createPost(db, c.id, { keys: b.keys, note: b.note });
      else await closePost(db, c.id, b.id);
      const [market, posts] = await Promise.all([tradeMarket(db, c.id), marketPosts(db, c.id)]);
      return json({ ...market, posts });
    }
    if (b.lite === true) {
      return json(await binderAction(db, c.id, b, new Date(), (d, me) => binderSummary(d, me, b.copyIds)));
    }
    return json(await binderAction(db, c.id, b));
  } catch (e) {
    return fail(e);
  }
}
