// sitemap.xml for the standalone site's public pages (see app/site/seo.server.ts). 404 when the site is off.
import { SITE_ENABLED, notFound } from "../site/shell.server";
import { indexingOn, sitemapXml } from "../site/seo.server";
import { packSitemapPaths } from "../site/seo-content.server";
import db from "../db.server";

export const loader = async () =>
  SITE_ENABLED() && indexingOn()
    ? new Response(sitemapXml(process.env, undefined, await packSitemapPaths(db)), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } })
    : notFound();
