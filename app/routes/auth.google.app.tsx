// Google sign-in opened in Chrome from Facebook's or Instagram's browser on Android (app/site/promos/app-chrome.ts).
// The same start as /auth/google. Its own address so the request log can count how many arrive and finish, and because the ad
// cookie choice made in the app comes along with it.
import type { LoaderFunctionArgs } from "react-router";
import { withCarriedChoice } from "../site/promos/app-choice.server";
import { loader as start } from "./auth.google";

export const loader = async (args: LoaderFunctionArgs) => withCarriedChoice(args.request, await start(args));
