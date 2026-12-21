// React button on Live Pulls and Biggest Hits Today (Trevor, Dec 21 2026: "a way for other people to react to pulls for
// live pulls and biggest hits of the day"). SITE_PULL_REACT: "on" = everyone; "off" = nobody; unset/"staff" = test
// accounts only (staff preview on live, which SITE_STAFF_PREVIEW=off also turns off).
// Reacting itself (rules, limits, storage) is emotes.server.ts reactToPulls, shared with chat's big-pull cards.
import { isTestEmail } from "../core/test-accounts.server";

const mode = (env: NodeJS.ProcessEnv) => (env.SITE_PULL_REACT || "staff").trim().toLowerCase();
/** On for every visitor: page shell, help facts, How It Works and Policies copy. */
export const pullReactOn = (env: NodeJS.ProcessEnv = process.env) => mode(env) === "on";
/** On for this visitor (store state). */
export const pullReactFor = (email: string | null | undefined, env: NodeJS.ProcessEnv = process.env) =>
  pullReactOn(env) || (mode(env) !== "off" && env.SITE_STAFF_PREVIEW !== "off" && isTestEmail(email, env));

/** Copy between <!--pullreact:start--> and <!--pullreact:end--> shows only once everyone has the button. */
export const withPullReactCopy = (html: string, on = pullReactOn()) =>
  on ? html.replace(/<!--pullreact:(start|end)-->/g, "") : html.replace(/<!--pullreact:start-->[\s\S]*?<!--pullreact:end-->/g, "");
