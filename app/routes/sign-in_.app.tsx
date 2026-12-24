// Where the free pack page's button lands in Chrome or Safari from inside Facebook and Instagram (app/site/promos/app-chrome.ts).
// The same sign-in as /sign-in, dressed for the free pack; its own address so the request log can count who arrives. The ad
// cookie choice made in the app comes along with it.
import type { LoaderFunctionArgs } from "react-router";
import { withCarriedChoice } from "../site/promos/app-choice.server";
import { loader as start } from "./sign-in";

export { action } from "./sign-in";
export const loader = async (args: LoaderFunctionArgs) => withCarriedChoice(args.request, await start(args));
