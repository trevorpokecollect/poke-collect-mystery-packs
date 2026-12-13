// GET/POST /api/catalog: All Cards search for the Want List (Trevor, Dec 13 2026). Rules: app/site/engage/catalog.server.ts.
//   GET ?q=<words>   -> { q, cards:[{key,name,set,number,finish,language,image,rarity,tcgplayerId}] }  (anyone)
//   GET ?wants=1     -> { wants:[{key,name,set,number,finish,language,image}] }  (signed in: my Want List with card info)
//   POST {action:"want-add", tcgplayerId, finish}  -> { added:{...card}, wants }
//   POST {action:"want-remove", key}               -> { wants }
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { json, sameOriginJson } from "../site/store/http.server";
import { gateApi } from "../site/waitlist/gate.server";
import { CatalogError, cardsForKeys, resolveCatalogCard, searchCatalog } from "../site/engage/catalog.server";

const MAX_WANTS = 500;

async function myWants(id: string) {
  const rows = await db.siteWant.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: MAX_WANTS, select: { cardKey: true } });
  const info = await cardsForKeys(db, rows.map((r) => r.cardKey));
  return rows.flatMap((r) => {
    const c = info.get(r.cardKey);
    return c ? [{ key: r.cardKey, ...c }] : [];
  });
}

const fail = (e: unknown) => {
  if (e instanceof CatalogError) return json({ error: e.message, code: e.code }, e.status);
  throw e;
};

export async function loader({ request }: LoaderFunctionArgs) {
  { const gated = gateApi(request); if (gated) return gated; }
  const q = new URL(request.url).searchParams;
  try {
    if (q.get("wants")) {
      const c = await currentCustomer(db, request);
      if (!c) return json({ error: "Sign In to see your Want List.", code: "sign_in" }, 401);
      return json({ wants: await myWants(c.id) });
    }
    return json(await searchCatalog(q.get("q")));
  } catch (e) {
    return fail(e);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  { const gated = gateApi(request); if (gated) return gated; }
  if (request.method !== "POST" || !sameOriginJson(request)) return json({ error: "Method not allowed." }, 405);
  const c = await currentCustomer(db, request);
  if (!c) return json({ error: "Sign In to save cards to your Want List.", code: "sign_in" }, 401);
  if (c.closedAt || c.frozenAt) return json({ error: "This account is on hold. Contact Support@cardbit.com.", code: "on_hold" }, 403);
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    if (b.action === "want-add") {
      if ((await db.siteWant.count({ where: { customerId: c.id } })) >= MAX_WANTS) return json({ error: `Your Want List is full (${MAX_WANTS} cards). Remove some first.`, code: "full" }, 409);
      const card = await resolveCatalogCard(db, { tcgplayerId: b.tcgplayerId, finish: b.finish });
      await db.siteWant.upsert({ where: { customerId_cardKey: { customerId: c.id, cardKey: card.key } }, create: { customerId: c.id, cardKey: card.key }, update: {} });
      return json({ added: card, wants: await myWants(c.id) });
    }
    if (b.action === "want-remove") {
      if (typeof b.key !== "string" || b.key.length > 400) return json({ error: "Choose a card." }, 400);
      await db.siteWant.deleteMany({ where: { customerId: c.id, cardKey: b.key } });
      return json({ wants: await myWants(c.id) });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return fail(e);
  }
}
