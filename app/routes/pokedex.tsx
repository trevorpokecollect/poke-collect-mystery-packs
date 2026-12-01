/** Cardbit standalone site: My Pokédex (F3). Only when CARDBIT_SITE=on. */
import type { LoaderFunctionArgs } from "react-router";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { pokedexPage } from "../site/pages.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) => (!SITE_ENABLED() ? notFound() : (gatePage(request) ?? htmlResponse(pokedexPage())));
