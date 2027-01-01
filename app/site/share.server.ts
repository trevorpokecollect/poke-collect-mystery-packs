import { FRIDAY_ID, fridayAnnounced } from "./core/friday";
import { HOME_SHARE, type Share } from "./shell.server";

// Link-preview text per page (banners in public/site/share/). Pages not listed use the home preview.
const SHARE: Record<string, string> = {
  packs: "Five Cardbit editions of Pokémon cards. Open a pack online and keep, ship or sell back every pull.",
  chase: "See the chase cards in every Cardbit pack before you open.",
  shop: "Buy Pokémon singles with Cardbits. They go straight to your vault, ready to ship.",
  "ship-together": "Ship your Cardbit vault cards together in one package.",
  help: "How Cardbit works: buy Cardbits, open packs online, then vault, ship or sell back your Pokémon cards.",
  welcome: "Join Cardbit email news and text alerts to earn up to 500 free Cardbits.",
};
export const PACK_SHARE: Record<string, { name: string; line: string }> = {
  cobalt: { name: "Mystery", line: "One Pokémon card per pack" },
  prism: { name: "Booster", line: "Five Pokémon cards per pack" },
  gold: { name: "Gold", line: "One Pokémon card per pack" },
  ember: { name: "Japanese", line: "One Japanese Pokémon card per pack" },
  amethyst: { name: "Wildcard", line: "One Pokémon card per pack" },
  chase: { name: "Chase", line: "One chase Pokémon card per pack, for a limited time" },
  grail: { name: "Grail", line: "One grail Pokémon card per pack" },
  collector: { name: "Collector", line: "One Pokémon card per pack" },
  bit: { name: "Bit", line: "One Pokémon card per pack" },
  pixel: { name: "Pixel", line: "One Pokémon card per pack" },
  crown: { name: "Crown", line: "One premium Pokémon card per pack" },
  emerald: { name: "Emerald", line: "One Pokémon card per pack" },
  sapphire: { name: "Sapphire", line: "One English Pokémon card per pack" },
  vintage: { name: "Vintage", line: "One vintage Pokémon card per pack, from the WOTC era through Black & White" },
  "holiday-box": { name: "Holiday Mystery Box", line: "One graded slab, sealed product or Pokémon card per box, for a limited time" },
  slab: { name: "Slab Pack", line: "One graded Pokémon slab per pack, spinning in 3D when you open it" },
  "booster-box": { name: "Booster Mystery Box", line: "Five different sealed Pokémon booster packs per box" },
  // Monday Madness (Dec 27 2026): sold on Mondays only.
  "madness-box": { name: "Monday Madness", line: "A mystery box sold only on Mondays: five Pokémon items in every box, each one a graded slab, a single or a sealed product" },
  // Friday Five (Dec 30 2026): sold on Fridays only.
  "friday-five": { name: "Friday Five", line: "Five Pokémon cards in every pack, sold only on Fridays" },
};
export const PACK_SLUGS: Record<string, string> = { mystery: "cobalt", booster: "prism", japanese: "ember", wildcard: "amethyst" };
export function shareFor(path: string, title: string): Share {
  const [base, id = ""] = path.split("/");
  const key = base === "packs" ? PACK_SLUGS[id.toLowerCase().replace(/-edition$/, "")] || id.toLowerCase() : "";
  // Its link preview says nothing until customers can know about it.
  const pack = key === FRIDAY_ID && !fridayAnnounced() ? undefined : PACK_SHARE[key];
  if (pack)
    return {
      title: key === "holiday-box" || key === "slab" || key === "booster-box" || key === "madness-box" || key === "friday-five" ? `${pack.name} · cardbit` : `${pack.name} Edition Pack · cardbit`,
      description: `${pack.line}. Open it online on Cardbit, then keep it in your vault, ship it or sell it back.`,
      image: `cardbit-share-${key}.png`,
      path: "/" + path,
    };
  return { ...HOME_SHARE, title, description: SHARE[base] ?? HOME_SHARE.description, path: "/" + path };
}
