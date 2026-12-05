// Holiday Tree ornaments (Dec 2026; app/site/engage/ornaments.server.ts ORNAMENTS).
//   node scripts/site/holiday/make-ornaments.mjs
// Writes public/site/img/holiday/ornaments/<id>.svg (64x64, flat with a soft shine, readable at 28 px).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "public/site/img/holiday/ornaments";
const cap = (cx = 32, y = 12) =>
  `<path d="M${cx - 3},${y - 2} Q${cx - 3},${y - 8} ${cx},${y - 8} Q${cx + 3},${y - 8} ${cx + 3},${y - 2}" fill="none" stroke="#E8C46A" stroke-width="2"/><rect x="${cx - 6}" y="${y - 2}" width="12" height="7" rx="1.5" fill="#E8C46A"/><path d="M${cx - 3},${y - 1}v5M${cx},${y - 1}v5M${cx + 3},${y - 1}v5" stroke="#A9832F" stroke-width="1"/>`;
const shine = (cx, cy, r) => `<path d="M${cx - r * 0.55},${cy - r * 0.2} Q${cx - r * 0.5},${cy - r * 0.6} ${cx - r * 0.1},${cy - r * 0.72}" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none" opacity=".55"/>`;
const ball = (fill, extra = "") => cap() + `<circle cx="32" cy="38" r="20" fill="${fill}" stroke="#fff" stroke-opacity=".35" stroke-width="1.5"/>${extra}` + shine(32, 38, 20);

const ART = {
  "frost-bauble": ball("#5FC3F2", `<g stroke="#E6F8FF" stroke-width="2" stroke-linecap="round"><path d="M32,28v20M23.3,33l17.4,10M23.3,43l17.4-10"/></g>`),
  peppermint: `<circle cx="32" cy="34" r="20" fill="#fff"/>${[0, 60, 120, 180, 240, 300].map((a) => `<path d="M32,34 L32,14 A20,20 0 0 1 42,16.7 Z" fill="#E8424F" transform="rotate(${a} 32 34)"/>`).join("")}<circle cx="32" cy="34" r="20" fill="none" stroke="#fff" stroke-width="2"/><path d="M12,34 l-6,-5 v10 z M52,34 l6,-5 v10 z" fill="#E8424F"/>`,
  "gold-bell": `${cap(32, 10)}<path d="M18,46 Q18,18 32,16 Q46,18 46,46 Z" fill="#FFC94D" stroke="#fff" stroke-opacity=".4" stroke-width="1.5"/><rect x="14" y="44" width="36" height="6" rx="3" fill="#E8A92F"/><circle cx="32" cy="53" r="4" fill="#E8A92F"/>${shine(30, 32, 14)}`,
  snowflake: `<g stroke="#CFF6FF" stroke-width="3.2" stroke-linecap="round" fill="none">${[0, 60, 120].map((a) => `<g transform="rotate(${a} 32 34)"><path d="M32,12v44"/><path d="M27,17l5,5 5-5M27,51l5-5 5,5"/></g>`).join("")}</g><circle cx="32" cy="34" r="4" fill="#fff"/>`,
  pinecone: `${cap(32, 10)}${[0, 1, 2, 3, 4].map((r) => [...Array(r % 2 ? 2 : 3)].map((_, i, a) => `<ellipse cx="${32 + (i - (a.length - 1) / 2) * 9}" cy="${20 + r * 7}" rx="${6 - r * 0.4}" ry="5" fill="${r % 2 ? "#9A6236" : "#B8783F"}" stroke="#5C3519" stroke-width="1"/>`).join("")).join("")}<path d="M26,12 q-8,-2 -12,4 M38,12 q8,-2 12,4" stroke="#3FBF6A" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  "candy-cane": `<path d="M38,56 V24 A9,9 0 0 0 20,24" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/><path d="M38,56 V24 A9,9 0 0 0 20,24" fill="none" stroke="#E8424F" stroke-width="9" stroke-linecap="round" stroke-dasharray="5 6"/><path d="M38,56 V24 A9,9 0 0 0 20,24" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>`,
  "gingerbread-bot": `<rect x="20" y="12" width="24" height="20" rx="5" fill="#C27A3A" stroke="#fff" stroke-width="1.6"/><rect x="24" y="17" width="16" height="10" rx="2" fill="#2B1A10"/><rect x="27" y="20" width="3" height="3" fill="#fff"/><rect x="34" y="20" width="3" height="3" fill="#fff"/><rect x="22" y="33" width="20" height="18" rx="4" fill="#C27A3A" stroke="#fff" stroke-width="1.6"/><circle cx="32" cy="39" r="2" fill="#E8424F"/><circle cx="32" cy="45" r="2" fill="#3FBF6A"/><path d="M22,38 h-7 M42,38 h7 M27,51 v6 M37,51 v6" stroke="#C27A3A" stroke-width="5" stroke-linecap="round"/><path d="M30,9 v3" stroke="#fff" stroke-width="2"/><circle cx="30" cy="8" r="2" fill="#5FC3F2"/>`,
  "mini-pack": `${cap(32, 10)}<path d="M18,16 h28 l-2,4 2,4 v26 l-2,4 2,4 h-28 l2,-4 -2,-4 v-26 l2,-4 z" fill="#4057F5" stroke="#fff" stroke-width="1.6"/><rect x="22" y="26" width="20" height="18" rx="3" fill="#17213B"/><path d="M28,29 v12 h6 a3,3 0 0 0 0,-6 h-6 h5 a3,3 0 0 0 0,-6 z" stroke="#2EE6F0" stroke-width="2" fill="none" stroke-linejoin="round"/><path d="M18,22 h28 M18,50 h28" stroke="#FFB65C" stroke-width="2"/>`,
  "gift-box": `<rect x="14" y="26" width="36" height="28" rx="3" fill="#3FBF6A" stroke="#fff" stroke-opacity=".5" stroke-width="1.5"/><rect x="12" y="20" width="40" height="9" rx="2" fill="#2FA457"/><rect x="29" y="20" width="6" height="34" fill="#FFC94D"/><path d="M32,20 c-4,-9 -15,-10 -14,-3 1,4 8,3 14,3 z M32,20 c4,-9 15,-10 14,-3 -1,4 -8,3 -14,3 z" fill="none" stroke="#FFC94D" stroke-width="3"/>`,
  "snow-globe": `<rect x="18" y="46" width="28" height="10" rx="3" fill="#8A5A2B"/><circle cx="32" cy="30" r="18" fill="#5FC3F2" fill-opacity=".35" stroke="#E6F8FF" stroke-width="2"/><path d="M24,42 l8,-14 8,14 z" fill="#3FBF6A"/><rect x="30" y="42" width="4" height="4" fill="#8A5A2B"/><g fill="#fff"><circle cx="22" cy="24" r="1.6"/><circle cx="40" cy="20" r="1.4"/><circle cx="36" cy="30" r="1.2"/><circle cx="26" cy="32" r="1.2"/><circle cx="31" cy="18" r="1.2"/></g>${shine(32, 30, 18)}`,
  holly: `<path d="M32,30 C22,16 10,22 8,30 C14,28 14,36 20,36 C20,42 28,42 32,30 Z" fill="#2FA457" stroke="#fff" stroke-opacity=".4" stroke-width="1.2"/><path d="M32,30 C42,16 54,22 56,30 C50,28 50,36 44,36 C44,42 36,42 32,30 Z" fill="#3FBF6A" stroke="#fff" stroke-opacity=".4" stroke-width="1.2"/><circle cx="28" cy="38" r="6" fill="#E8424F"/><circle cx="37" cy="40" r="6" fill="#E8424F"/><circle cx="32" cy="32" r="6" fill="#FF5466"/><circle cx="30" cy="30" r="1.8" fill="#fff" opacity=".7"/>`,
  "top-star": `<path d="M32,6 l7.6,15.4 17,2.5 -12.3,12 2.9,16.9 -15.2,-8 -15.2,8 2.9,-16.9 -12.3,-12 17,-2.5 z" fill="#FFD84A" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M32,16 l3.6,7.4 8,1.2" stroke="#fff" stroke-width="2" fill="none" opacity=".6" stroke-linecap="round"/>`,
};

mkdirSync(OUT, { recursive: true });
for (const [id, body] of Object.entries(ART)) {
  writeFileSync(join(OUT, `${id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${body}</svg>\n`);
}
console.log("wrote", Object.keys(ART).length, "ornaments to", OUT);
