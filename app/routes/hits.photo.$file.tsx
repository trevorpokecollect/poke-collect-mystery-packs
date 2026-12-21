/** Automatic Mail Day photos on /hits (Dec 15 2026): /hits/photo/<id>-<240|360|480|1080>.webp from SiteMailDayHit. Hidden = 404. */
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { SITE_ENABLED, notFound } from "../site/shell.server";
import { mailDayPhoto } from "../site/promos/mailday-auto.server";

export const loader = async ({ params }: LoaderFunctionArgs) => {
  if (!SITE_ENABLED()) return notFound();
  const m = /^([a-z0-9]{10,40})-(240|360|480|1080)\.webp$/.exec(String(params.file ?? ""));
  const img = m ? await mailDayPhoto(db, m[1], Number(m[2])) : null;
  if (!img) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  // ?v= changes with the bytes, so browsers keep a copy for a day; a hidden photo stops being served at once here,
  // so the shared (CDN) cache stays short.
  return new Response(new Uint8Array(img), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400, s-maxage=300", "X-Content-Type-Options": "nosniff" },
  });
};
