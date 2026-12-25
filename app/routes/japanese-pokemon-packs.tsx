/** cardbit.com/japanese-pokemon-packs: "Open Japanese Pokémon Packs Online" search page (Dec 24 2026). Switch: SITE_SEARCH_PAGES. */
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { guideResponse } from "../site/guides.server";
import { SITE_ENABLED, notFound } from "../site/shell.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) => (!SITE_ENABLED() ? notFound() : (gatePage(request) ?? guideResponse(db, request, "japanese")));
