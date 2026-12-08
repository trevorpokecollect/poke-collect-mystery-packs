/** Cardbit standalone site: Mail Day Reward (photo of a shipped package -> Bonus Cardbits). Dec 8 2026. */
import type { LoaderFunctionArgs } from "react-router";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { maildayPage } from "../site/promos/mailday.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) => (!SITE_ENABLED() ? notFound() : (gatePage(request) ?? htmlResponse(maildayPage())));
