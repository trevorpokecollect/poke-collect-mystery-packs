/** Cardbit standalone site: Trade Market (Dec 13 2026). Only when binders are on (social flags). */
import type { LoaderFunctionArgs } from "react-router";
import { htmlResponse, notFound } from "../site/shell.server";
import { marketPage } from "../site/pages.server";
import { gatePage } from "../site/waitlist/gate.server";
import { bindersOn } from "../site/engage/social/flags";

export const loader = async ({ request }: LoaderFunctionArgs) => (!bindersOn() ? notFound() : (gatePage(request) ?? htmlResponse(marketPage())));
