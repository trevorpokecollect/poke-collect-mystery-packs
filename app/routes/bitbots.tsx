/** Cardbit standalone site: BitBots collection page (Dec 12 2026). Only when CARDBIT_SITE=on. */
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { SITE_ENABLED, htmlResponse, notFound } from "../site/shell.server";
import { bitbotsPage } from "../site/pages.server";
import { gatePage } from "../site/waitlist/gate.server";

export const loader = async ({ request }: LoaderFunctionArgs) =>
  !SITE_ENABLED() ? notFound() : (gatePage(request) ?? htmlResponse(bitbotsPage(await currentCustomer(db, request))));
