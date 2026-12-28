// Public Daily Giveaway prize photos: /media/giveaway/<prize id>/v<version>. The version changes with every upload,
// so responses are cached for a year.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { prizePhoto } from "../site/promos/giveaway-prizes.server";

export async function loader({ params }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const id = params.id ?? "";
  const want = /^v(\d{1,6})$/.exec(params.version ?? "");
  if (!/^[a-z0-9]{10,40}$/i.test(id) || !want) return new Response("Not found", { status: 404 });
  const p = await prizePhoto(db, id);
  if (!p?.photo || !p.photoType) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  if (Number(want[1]) !== p.photoV)
    return new Response(null, { status: 302, headers: { Location: `/media/giveaway/${id}/v${p.photoV}`, "Cache-Control": "public, max-age=60" } });
  const body = new Uint8Array(p.photo.buffer as ArrayBuffer, p.photo.byteOffset, p.photo.byteLength);
  return new Response(body, {
    headers: {
      "Content-Type": p.photoType,
      "Content-Length": String(body.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
