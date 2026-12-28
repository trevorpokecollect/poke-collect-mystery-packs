// Public slab media: /media/slab/<id>/v<version>/{turntable.mp4,poster.jpg,front.jpg,back.jpg}.
// The version in the path changes whenever the file does, so responses are cached for a year (Railway CDN).
// Cross-origin on purpose: Card Broker (another domain) shows these public pictures on its staff screens.
// Range requests are honored: Safari and iOS only play MP4 that can be fetched in ranges.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { FILES, mediaFile, parseRange } from "../site/slabs/renders.server";

export async function loader({ params, request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const file = params.file as keyof typeof FILES;
  const id = params.id ?? "";
  const want = /^v(\d{1,6})$/.exec(params.version ?? "");
  if (!(file in FILES) || !/^[a-z0-9]{10,40}$/i.test(id) || !want) return new Response("Not found", { status: 404 });
  const f = await mediaFile(db, id, file);
  if (!f || !f.data) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  if (Number(want[1]) !== f.version) {
    return new Response(null, { status: 302, headers: { Location: `/media/slab/${id}/v${f.version}/${file}`, "Cache-Control": "public, max-age=60" } });
  }
  const size = f.data.length;
  const base = {
    "Content-Type": f.type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
  };
  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
  const body = new Uint8Array(f.data.buffer as ArrayBuffer, f.data.byteOffset, f.data.byteLength);
  if (range) {
    return new Response(body.subarray(range.start, range.end + 1), {
      status: 206,
      headers: { ...base, "Content-Range": `bytes ${range.start}-${range.end}/${size}`, "Content-Length": String(range.end - range.start + 1) },
    });
  }
  return new Response(body, { headers: { ...base, "Content-Length": String(size) } });
}
