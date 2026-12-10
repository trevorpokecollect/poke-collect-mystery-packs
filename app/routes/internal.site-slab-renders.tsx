// Card Broker Slab Videos ↔ site render queue (/internal/site-slab-renders). Server-to-server only (pairing secret).
// POST {op:"list", status?, q?} → {renders, counts, workers}
// POST {op:"queue", grader, cert, title?, front:<base64>, back:<base64>, actor?} → render summary
// POST {op:"requeue", id} → {ok}
// POST {op:"remove", id} → {removed}
// POST {op:"status", certs:[{grader,cert}]} → {statuses:[{grader,cert,state,redo,doneAt,error,issues,still}]} (Dec 9 2026)
//      state "check" = the render's automatic check found issues (issues[]); the slab waits for staff
// POST {op:"review", grader, cert, action:"approve"|"redo"} → {ok, state} (render check, Dec 9 2026)
// POST {op:"rejected"} → {slabs:[{grader,cert,title,issues,still,copies:[{id,status,priceBits,location}]}]} listings to remove
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { brokerActor, cardBrokerAuthorized } from "../site/core/internal-auth.server";
import { SlabRenderError, listRenders, queueRender, rejectedSlabs, removeRender, renderStatuses, requeueRender, reviewRender } from "../site/slabs/renders.server";

export const loader = () => new Response("Not found", { status: 404 });

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !cardBrokerAuthorized(request)) return Response.json({ error: "Unavailable." }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 36_000_000) return Response.json({ error: "Too large." }, { status: 413 });
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 422 });
  }
  const headers = { "Cache-Control": "no-store" };
  const actor = (typeof b.actor === "string" ? b.actor.slice(0, 200) : null) ?? brokerActor(request);
  try {
    if (b.op === "list") return Response.json(await listRenders(db, b), { headers });
    if (b.op === "queue") return Response.json(await queueRender(db, b, actor), { headers });
    if (b.op === "requeue") return Response.json(await requeueRender(db, b.id, actor), { headers });
    if (b.op === "status") return Response.json(await renderStatuses(db, b.certs), { headers });
    if (b.op === "review") return Response.json(await reviewRender(db, b, actor), { headers });
    if (b.op === "rejected") return Response.json(await rejectedSlabs(db), { headers });
    if (b.op === "remove") return Response.json(await removeRender(db, b.id), { headers });
  } catch (e) {
    if (e instanceof SlabRenderError) return Response.json({ error: e.message }, { status: 422, headers });
    throw e;
  }
  return Response.json({ error: "Unknown op." }, { status: 422 });
}
