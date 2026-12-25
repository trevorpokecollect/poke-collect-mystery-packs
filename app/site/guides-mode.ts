// Search pages switch (Dec 24 2026: pages for what people type into Google). No imports, so the sitemap, footer and
// search block can read it too.
//
// SITE_SEARCH_PAGES (Railway):
//   staff (default)  customers and Google get the normal "Page Not Found". Staff accounts can open the pages to check them.
//   on               open to everyone, indexable, and linked from the footer, the sitemap and the search block.
//   off              gone for everyone, staff included.
export type GuidesMode = "off" | "staff" | "on";
export function guidesMode(env: NodeJS.ProcessEnv = process.env): GuidesMode {
  const v = String(env.SITE_SEARCH_PAGES ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : "staff";
}
export const guidesLive = (env: NodeJS.ProcessEnv = process.env) => guidesMode(env) === "on";

export const JAPANESE_GUIDE = "/japanese-pokemon-packs";
export const LEGIT_GUIDE = "/are-online-pack-openings-legit";
/** Public paths for the sitemap: none until the switch is on. */
export const guidePaths = (env: NodeJS.ProcessEnv = process.env) => (guidesLive(env) ? [JAPANESE_GUIDE, LEGIT_GUIDE] : []);
