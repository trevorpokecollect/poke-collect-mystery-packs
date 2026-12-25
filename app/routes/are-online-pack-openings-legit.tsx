/** cardbit.com/are-online-pack-openings-legit: "Are Online Pokémon Pack Openings Legit" search page (Dec 24 2026). Switch: SITE_SEARCH_PAGES. */
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { guideResponse } from "../site/guides.server";
import { SITE_ENABLED, notFound } from "../site/shell.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) => (!SITE_ENABLED() ? notFound() : (gatePage(request) ?? guideResponse(db, request, "legit")));
