// GET/POST /api/binders: showcase binders + Trade Matches (Dec 12 2026). Rules: app/site/engage/social/binders.server.ts.
//   GET                 -> { binders, vault, settings, limits }   (my binders, every one, plus my vault cards)
//   GET ?matches=1      -> { matches, wants, hasTradeBinder, counts }
//   POST {action:"create", title, theme, forTrade, public}
//   POST {action:"update", id, title?, theme?, forTrade?, public?}  POST {action:"delete", id}
//   POST {action:"add", id, copyIds}  POST {action:"remove", copyIds}  POST {action:"order", id, copyIds}
//   POST {action:"settings", wantsShared}
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { bindersOn } from "../site/engage/social/flags";
import { SocialError } from "../site/engage/social/friends.server";
import { binderAction, myBinders, tradeMatches } from "../site/engage/social/binders.server";

const fail = (e: unknown) => {
  if (e instanceof SocialError) return json({ error: e.message, code: e.code }, e.status);
  throw e;
};

async function who(request: Request) {
  const c = await currentCustomer(db, request);
  if (!c) return { res: json({ error: "Sign In to use binders.", code: "sign_in" }, 401) };
  if (c.closedAt || c.frozenAt) return { res: json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "on_hold" }, 403) };
  if (!c.username) return { res: json({ error: "Pick a username first.", code: "username" }, 403) };
  return { c };
}

export async function loader({ request }: LoaderFunctionArgs) {
  if (!bindersOn()) return new Response("Not found", { status: 404 });
  { const gated = gateApi(request); if (gated) return gated; }
  const { c, res } = await who(request);
  if (!c) return res;
  try {
    return json(new URL(request.url).searchParams.get("matches") ? await tradeMatches(db, c.id) : await myBinders(db, c.id));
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
    return json(await binderAction(db, c.id, b));
  } catch (e) {
    return fail(e);
  }
}
