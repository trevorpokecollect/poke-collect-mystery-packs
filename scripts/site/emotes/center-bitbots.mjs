// Centers every BitBot starter icon in its circle (Trevor, Dec 18 2026: "make sure that the bitbot is more centered, you
// may need to check all of them"). Each character's `center: [dx, dy]` in characters.mjs was measured from the drawn art
// (visible bounding box, blended with the art's weight sideways so a prop like Prospix's pickaxe doesn't drag the body
// off-center). This wraps everything after the two backdrop rects in <g data-center transform="translate(dx dy)">;
// make-emotes.mjs unwraps it and applies the same shift to every emote and idle. Run after make-bitbots.mjs:
//   node scripts/site/emotes/center-bitbots.mjs [characterId ...] && node scripts/site/emotes/make-emotes.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHARACTERS } from "./characters.mjs";

const SRC = "public/site/assets";
/** Removes a centering wrapper (also used by make-emotes.mjs). */
export const uncenter = (svg) => !svg.includes("<g data-center=") ? svg
  : svg.replace(/<g data-center="[^"]*" transform="[^"]*">/, "").replace(/<\/g>(?=\s*<\/g>\s*(?:<metadata>[\s\S]*<\/metadata>)?\s*<\/svg>\s*$)/, "");
const only = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) for (const c of CHARACTERS) {
  if (c.raster || !c.center || (only.length && !only.includes(c.id))) continue;
  const file = join(SRC, c.base);
  let svg = readFileSync(file, "utf8");
  svg = uncenter(svg);
  const open = svg.match(/<g clip-path="[^"]*">/);
  if (!open) throw new Error(`${c.id}: no clip group`);
  // Skip the backdrop: the first two <rect width="256" ...> after the clip group's opening tag.
  let at = svg.indexOf(open[0]) + open[0].length;
  for (let k = 0; k < 2; k++) {
    const r = svg.indexOf('<rect width="256"', at);
    if (r < 0 || svg.slice(at, r).trim()) break;
    at = svg.indexOf("/>", r) + 2;
  }
  // The clip group's closing tag: the last </g> before </svg> or a trailing <metadata> (first-wave icons carry C2PA data).
  const end = svg.search(/<\/g>\s*(?:<metadata>[\s\S]*<\/metadata>)?\s*<\/svg>\s*$/);
  if (end < 0) throw new Error(`${c.id}: no closing group`);
  const [dx, dy] = c.center;
  svg = svg.slice(0, at) + `<g data-center="${dx} ${dy}" transform="translate(${dx} ${dy})">` + svg.slice(at, end) + "</g>" + svg.slice(end);
  writeFileSync(file, svg);
  console.log("centered", c.id, dx, dy);
}
