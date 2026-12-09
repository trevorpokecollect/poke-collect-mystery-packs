// Render worker on Trevor's PC ↔ site (/internal/slab-render-worker). Bearer SLAB_RENDER_WORKER_TOKEN (its own
// token, so the PC never holds the Card Broker pairing secret). Off unless the token is set (32+ chars).
// GET  ?op=photo&id=&side=front|back&worker=          → image bytes
// POST {op:"claim", worker, info?}                    → {job: {id, grader, cert, title, version, attempts} | null}
// POST {op:"heartbeat", id, worker}                    → {ok}
// POST {op:"fail", id, worker, error}                  → {ok}
// POST ?op=complete&id=&worker=&renderMs=  multipart: video (mp4), poster (jpg), optional back (jpg/png/webp), optional webm, optional alpha (stacked-alpha mp4) → {ok}
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { workerAuthorized } from "../site/slabs/worker-auth.server";
import { MAX_POSTER_BYTES, MAX_VIDEO_BYTES, SlabRenderError, claimJob, completeJob, failJob, heartbeat, jobPhoto } from "../site/slabs/renders.server";

const noStore = { "Cache-Control": "no-store" };
const deny = () => Response.json({ error: "Unavailable." }, { status: 403, headers: noStore });
const fail = (e: unknown) => {
  if (e instanceof SlabRenderError) return Response.json({ error: e.message }, { status: 409, headers: noStore });
  throw e;
};

export async function loader({ request }: LoaderFunctionArgs) {
  if (!workerAuthorized(request)) return deny();
  const u = new URL(request.url);
  if (u.searchParams.get("op") !== "photo") return Response.json({ error: "Unknown op." }, { status: 422 });
  try {
    const p = await jobPhoto(db, u.searchParams.get("id"), u.searchParams.get("side"), u.searchParams.get("worker"));
    return new Response(new Uint8Array(p.data), { headers: { ...noStore, "Content-Type": p.type, "Content-Length": String(p.data.length) } });
  } catch (e) {
    return fail(e);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !workerAuthorized(request)) return deny();
  const u = new URL(request.url);
  try {
    if (u.searchParams.get("op") === "complete") {
      const len = Number(request.headers.get("content-length") || 0);
      if (len > 2 * MAX_VIDEO_BYTES + 2 * MAX_POSTER_BYTES + 100_000) return Response.json({ error: "Too large." }, { status: 413 });
      const form = await request.formData();
      const video = form.get("video");
      const poster = form.get("poster");
      const back = form.get("back"); // optional back-view still (worker 2026-12-08+)
      const webm = form.get("webm"); // optional transparent VP9 WebM (worker 2026-12-09+)
      const alpha = form.get("alpha"); // optional stacked-alpha MP4 (worker 2026-12-09e+)
      const quality = form.get("quality"); // optional render check JSON (worker 2026-12-09g+)
      if (!(video instanceof Blob) || !(poster instanceof Blob)) return Response.json({ error: "Send video and poster." }, { status: 422 });
      return Response.json(
        await completeJob(db, u.searchParams.get("id"), u.searchParams.get("worker"), {
          video: new Uint8Array(await video.arrayBuffer()),
          poster: new Uint8Array(await poster.arrayBuffer()),
          back: back instanceof Blob ? new Uint8Array(await back.arrayBuffer()) : null,
          webm: webm instanceof Blob ? new Uint8Array(await webm.arrayBuffer()) : null,
          alpha: alpha instanceof Blob ? new Uint8Array(await alpha.arrayBuffer()) : null,
          renderMs: u.searchParams.get("renderMs"),
          quality: typeof quality === "string" ? quality : quality && typeof quality === "object" && "text" in quality ? await (quality as Blob).text() : null,
        }),
        { headers: noStore },
      );
    }
    const raw = await request.text();
    if (raw.length > 20_000) return Response.json({ error: "Too large." }, { status: 413 });
    const b = JSON.parse(raw) as Record<string, unknown>;
    if (b.op === "claim") return Response.json(await claimJob(db, b.worker, b.info), { headers: noStore });
    if (b.op === "heartbeat") return Response.json(await heartbeat(db, b.id, b.worker), { headers: noStore });
    if (b.op === "fail") return Response.json(await failJob(db, b.id, b.worker, b.error), { headers: noStore });
    return Response.json({ error: "Unknown op." }, { status: 422 });
  } catch (e) {
    if (e instanceof SyntaxError) return Response.json({ error: "Invalid JSON." }, { status: 422 });
    return fail(e);
  }
}
