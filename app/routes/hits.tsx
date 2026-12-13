/** Cardbit standalone site: Shipped Hits wall (Mail Day photos). Dec 13 2026. See app/site/promos/hits.ts. */
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { hitsPage, loadHitTiles } from "../site/promos/hits.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) =>
  !SITE_ENABLED() ? notFound() : (gatePage(request) ?? htmlResponse(hitsPage(await loadHitTiles(db))));
