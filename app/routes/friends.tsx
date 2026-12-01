/** Cardbit standalone site: Friends & Trades (Dec 1 2026). Only when the site and chat are on (social flags). */
import type { LoaderFunctionArgs } from "react-router";
import { htmlResponse, notFound } from "../site/shell.server";
import { friendsPage } from "../site/pages.server";
import { gatePage } from "../site/waitlist/gate.server";
import { socialOn } from "../site/engage/social/flags";

export const loader = async ({ request }: LoaderFunctionArgs) => (!socialOn() ? notFound() : (gatePage(request) ?? htmlResponse(friendsPage())));
