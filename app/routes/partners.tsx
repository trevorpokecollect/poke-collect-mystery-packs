/** Cardbit standalone site: Partners (Poke-Collect shop + buylist, Poke-Collect's Whatnot credit and shows). Dec 4 2026. */
import type { LoaderFunctionArgs } from "react-router";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { partnersPage } from "../site/partners.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) => (!SITE_ENABLED() ? notFound() : (gatePage(request) ?? htmlResponse(partnersPage())));
