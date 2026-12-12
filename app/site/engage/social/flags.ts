// Usernames, friends and friend chat ride on live chat: on whenever SITE_CHAT=on, unless SITE_SOCIAL=off.
// Trades can be switched off on their own with SITE_TRADES=off (kill switch).
export const socialOn = (env: NodeJS.ProcessEnv = process.env) => env.CARDBIT_SITE === "on" && env.SITE_CHAT === "on" && env.SITE_SOCIAL !== "off";
export const tradesOn = (env: NodeJS.ProcessEnv = process.env) => socialOn(env) && env.SITE_TRADES !== "off";
// Showcase binders + Trade Matches (Dec 12 2026) ride on social; SITE_BINDERS=off is their kill switch.
export const bindersOn = (env: NodeJS.ProcessEnv = process.env) => socialOn(env) && env.SITE_BINDERS !== "off";
