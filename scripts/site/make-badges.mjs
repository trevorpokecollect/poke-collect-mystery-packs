// Cardbit collectible badge art (Trevor, Dec 1 2026): one original SVG per Missions badge, written to
// public/site/img/badges/<mission id>.svg. Original shapes and pictograms only: no Pokémon artwork, sprites,
// Poké Ball or Pokédex device imagery. Run: node scripts/site/make-badges.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const OUT = path.resolve("public/site/img/badges");

const METAL = {
  bronze: ["#ffd2a1", "#d98d4f", "#7a4219"],
  silver: ["#ffffff", "#b9c7cf", "#5d6d77"],
  gold: ["#fff1c2", "#ffb65c", "#a35f12"],
  holo: ["#e8fffe", "#00e6e1", "#2a3fd6"],
};

// Shapes by group, 120x120 viewBox. Each returns [outer rim path, inner face path].
const poly = (n, r, rot = -90, cx = 60, cy = 60) =>
  "M" + Array.from({ length: n }, (_, i) => {
    const a = ((rot + (360 / n) * i) * Math.PI) / 180;
    return (cx + r * Math.cos(a)).toFixed(2) + " " + (cy + r * Math.sin(a)).toFixed(2);
  }).join("L") + "Z";
const circle = (r) => `M${60 - r} 60a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 -${2 * r} 0Z`;
const seal = (ro, ri, n) =>
  "M" + Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 ? ri : ro, a = ((-90 + (180 / n) * i) * Math.PI) / 180;
    return (60 + r * Math.cos(a)).toFixed(2) + " " + (60 + r * Math.sin(a)).toFixed(2);
  }).join("L") + "Z";
const shield = (s) => {
  const k = s / 50;
  const p = (x, y) => `${(60 + (x - 60) * k).toFixed(2)} ${(60 + (y - 60) * k).toFixed(2)}`;
  return `M${p(60, 8)}L${p(104, 22)}C${p(104, 64)} ${p(90, 94)} ${p(60, 112)}C${p(30, 94)} ${p(16, 64)} ${p(16, 22)}Z`;
};
const SHAPES = {
  Collections: [poly(6, 54), poly(6, 45)],
  "Pokédex": [seal(56, 50, 20), circle(43)],
  Packs: [shield(50), shield(41)],
  Daily: [circle(54), circle(45)],
  Vault: [poly(8, 54, -67.5), poly(8, 45, -67.5)],
};

// Original pictograms, drawn around (60,60) inside ~56px.
const W = 'fill="#fff"';
const S = 'fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"';
const St = (color = "#fff", w = 5) => `fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const flame = (t = "") => `<path ${W} transform="${t}" d="M60 30c6 12 18 19 18 35a18 18 0 0 1-36 0c0-9 4-14 9-18 0 6 2 10 6 12-2-10 0-21 3-29z"/>`;
const drop = (t = "") => `<path ${W} transform="${t}" d="M60 32c10 14 17 22 17 32a17 17 0 0 1-34 0c0-10 7-18 17-32z"/>`;
const leaf = (t = "") => `<g transform="${t}"><path ${W} d="M38 82c0-26 17-43 45-45-2 28-19 45-45 45z"/><path fill="none" stroke="#0006" stroke-width="3" stroke-linecap="round" d="M42 78l26-26"/></g>`;
const ICONS = {
  // Collections
  eeveelutions: (() => {
    const cols = ["#4aa8ff", "#ffd84a", "#ff7a3d", "#c77dff", "#2a2f45", "#5fd67a", "#9ee8ff", "#ff9ed2"];
    return cols.map((c, i) => `<path transform="rotate(${i * 45} 60 60)" fill="${c}" stroke="#fff" stroke-width="2" d="M60 26l6 14-6 6-6-6z"/>`).join("") +
      `<circle cx="60" cy="60" r="13" fill="#c98a4b" stroke="#fff" stroke-width="3"/>`;
  })(),
  "kanto-starters": leaf("translate(60 60) scale(.6) translate(-60 -60) translate(-30 22)") + flame("translate(60 60) scale(.6) translate(-60 -60) translate(0 -30)") + drop("translate(60 60) scale(.6) translate(-60 -60) translate(30 22)"),
  "pikachu-line": `<path ${W} d="M66 26L40 64h16l-8 30 32-40H64l10-28z"/>`,
  "legendary-birds": [-28, 0, 28].map((r) => `<g transform="rotate(${r} 60 92)"><path ${W} d="M60 30c10 9 12 27 3 44l-3 16-3-16c-9-17-7-35 3-44z"/><path stroke="#0005" stroke-width="2.5" d="M60 40v48"/></g>`).join(""),
  "legendary-beasts": `<g ${W}><ellipse cx="60" cy="72" rx="16" ry="13"/><ellipse cx="40" cy="54" rx="7" ry="9"/><ellipse cx="52" cy="40" rx="7" ry="9"/><ellipse cx="68" cy="40" rx="7" ry="9"/><ellipse cx="80" cy="54" rx="7" ry="9"/></g>`,
  "tower-duo": `<g ${W}><path d="M34 90V52l10-16 10 16v38z"/><path d="M66 90V44l10-16 10 16v46z"/></g><g fill="#0005"><rect x="41" y="60" width="6" height="8" rx="2"/><rect x="73" y="54" width="6" height="8" rx="2"/><rect x="73" y="70" width="6" height="8" rx="2"/></g><path ${S} d="M28 92h64"/>`,
  "weather-trio": `<circle cx="48" cy="46" r="12" fill="#ffd84a"/><path ${W} d="M44 78a13 13 0 0 1 3-26 17 17 0 0 1 32 4 11 11 0 0 1-1 22z"/><path fill="none" stroke="#9ee8ff" stroke-width="5" stroke-linecap="round" d="M36 92c6-5 10-5 16 0s10 5 16 0 10-5 16 0"/>`,
  "mew-mewtwo": `<path ${S} d="M46 28c0 16 28 16 28 32s-28 16-28 32"/><path ${St("#ffd0f0")} d="M74 28c0 16-28 16-28 32s28 16 28 32"/><path stroke="#fff" stroke-width="3" stroke-linecap="round" d="M52 36h16M52 52h16M52 68h16M52 84h16" opacity=".7"/>`,
  "gengar-line": `<path ${W} d="M40 90V56a20 20 0 0 1 40 0v34l-7-7-6 7-7-7-7 7-6-7z"/><ellipse cx="52" cy="56" rx="4" ry="6" fill="#3a1f5c"/><ellipse cx="68" cy="56" rx="4" ry="6" fill="#3a1f5c"/>`,
  "dragonite-line": `<path ${W} d="M32 84c4-24 20-44 52-54-6 9-8 15-6 22-7 0-11 2-13 7 5 0 8 2 9 6-14 0-28 7-42 19z"/><path fill="none" stroke="#0005" stroke-width="2.5" stroke-linecap="round" d="M40 78c10-14 22-26 38-40"/>`,
  // Packs
  "first-pack": `<path ${W} d="M42 34h36v52a4 4 0 0 1-4 4H46a4 4 0 0 1-4-4z"/><path fill="#fff" d="M42 34l4-6 4 6 4-6 4 6 4-6 4 6 4-6 4 6 4-6 4 6"/><path fill="none" stroke="#0006" stroke-width="3" stroke-dasharray="4 3" d="M42 46h36"/><path fill="#ffd84a" d="M60 56l4 9 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z"/>`,
  "packs-10": `<g ${W}><rect x="30" y="38" width="30" height="44" rx="4" transform="rotate(-12 45 60)" opacity=".55"/><rect x="45" y="34" width="30" height="46" rx="4" opacity=".8"/><rect x="58" y="38" width="30" height="44" rx="4" transform="rotate(12 73 60)"/></g>`,
  "packs-50": `<path ${W} d="M40 46h40v40a4 4 0 0 1-4 4H44a4 4 0 0 1-4-4z"/><path fill="#ffd84a" stroke="#fff" stroke-width="2" d="M40 40l8-12 12 9 12-9 8 12z"/><path fill="#0005" d="M60 56l4 9 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z"/>`,
  "legendary-1": `<path fill="#fff" d="M40 46l10-14h20l10 14-20 44z"/><path fill="#0003" d="M40 46h40L60 90zM50 32l10 14 10-14z"/><path fill="none" stroke="#fff" stroke-width="2" d="M40 46h40M50 32l10 14 10-14"/>`,
  "legendary-5": `<path ${W} d="M30 80l-4-38 18 14 16-24 16 24 18-14-4 38z"/><rect x="30" y="82" width="60" height="8" rx="3" fill="#fff"/><circle cx="60" cy="64" r="6" fill="#c77dff"/><circle cx="42" cy="68" r="4" fill="#4aa8ff"/><circle cx="78" cy="68" r="4" fill="#5fd67a"/>`,
  // Daily
  "streak-7": flame() + Array.from({ length: 7 }, (_, i) => { const a = ((200 + i * 23.3) * Math.PI) / 180; return `<circle cx="${(60 + 40 * Math.cos(a)).toFixed(1)}" cy="${(64 - 40 * Math.sin(a)).toFixed(1)}" r="3.4" fill="#fff"/>`; }).join(""),
  "streak-30": flame("translate(-14 4) scale(.82) translate(10 6)") + flame("translate(14 0) scale(.9) translate(-4 4)"),
  // Vault
  "first-ship": `<path ${W} d="M60 28l30 14v34L60 92 30 76V42z"/><path fill="#0004" d="M60 56l30-14v34L60 92z"/><path fill="none" stroke="#0006" stroke-width="3" d="M45 35l30 14v10"/>`,
  "sellback-10": `<path ${S} d="M36 54a26 26 0 0 1 46-12"/><path fill="#fff" d="M86 30l-2 18-16-6z"/><path ${S} d="M84 66a26 26 0 0 1-46 12"/><path fill="#fff" d="M34 90l2-18 16 6z"/>`,
  "want-1": `<path ${W} d="M60 90L34 64a15 15 0 0 1 26-20 15 15 0 0 1 26 20z"/>`,
  // Pokédex milestones (field research theme)
  "dex-25": `<circle cx="54" cy="54" r="18" fill="none" stroke="#fff" stroke-width="7"/><path ${St("#fff", 9)} d="M68 68l16 16"/><circle cx="48" cy="48" r="5" fill="#ffffff80"/>`,
  "dex-100": `<circle cx="60" cy="60" r="28" fill="none" stroke="#fff" stroke-width="5"/><path fill="#ff7a6b" d="M60 34l7 26H53z"/><path fill="#fff" d="M60 86l-7-26h14z"/><circle cx="60" cy="60" r="4" fill="#0006"/>`,
  "dex-250": `<path ${W} d="M60 32l36 14-36 14-36-14z"/><path ${W} d="M40 54v14c0 6 9 11 20 11s20-5 20-11V54l-20 8z"/><path ${St("#fff", 3)} d="M92 48v20"/><circle cx="92" cy="72" r="4" fill="#ffd84a"/>`,
};

// [id, group, metal, face colors]
const BADGES = [
  ["first-pack", "Packs", "bronze", ["#3c4fe0", "#1a2370"]],
  ["packs-10", "Packs", "silver", ["#3c4fe0", "#1a2370"]],
  ["packs-50", "Packs", "gold", ["#3c4fe0", "#1a2370"]],
  ["legendary-1", "Packs", "silver", ["#8a4fd8", "#2c1458"]],
  ["legendary-5", "Packs", "gold", ["#8a4fd8", "#2c1458"]],
  ["streak-7", "Daily", "silver", ["#ff8a3d", "#7a2410"]],
  ["streak-30", "Daily", "gold", ["#ff8a3d", "#7a2410"]],
  ["first-ship", "Vault", "bronze", ["#1fb59a", "#0b4a42"]],
  ["sellback-10", "Vault", "silver", ["#1fb59a", "#0b4a42"]],
  ["want-1", "Vault", "bronze", ["#ff5f8f", "#6e1634"]],
  ["dex-25", "Pokédex", "bronze", ["#00c9c4", "#0a3d4a"]],
  ["dex-100", "Pokédex", "silver", ["#00c9c4", "#0a3d4a"]],
  ["dex-250", "Pokédex", "holo", ["#00c9c4", "#0a3d4a"]],
  ["collection-eeveelutions", "Collections", "gold", ["#b07a4a", "#3e2414"]],
  ["collection-kanto-starters", "Collections", "gold", ["#3fae6a", "#123c2a"]],
  ["collection-pikachu-line", "Collections", "silver", ["#f2c21b", "#6b4a00"]],
  ["collection-legendary-birds", "Collections", "gold", ["#3d8bff", "#0f2a66"]],
  ["collection-legendary-beasts", "Collections", "gold", ["#c2563a", "#4a170c"]],
  ["collection-tower-duo", "Collections", "silver", ["#e05a5a", "#3b1530"]],
  ["collection-weather-trio", "Collections", "gold", ["#2fa3c9", "#0e2f4a"]],
  ["collection-mew-mewtwo", "Collections", "holo", ["#d36bd8", "#3e1452"]],
  ["collection-gengar-line", "Collections", "silver", ["#7b4fc9", "#1e1238"]],
  ["collection-dragonite-line", "Collections", "gold", ["#e8913a", "#3d1f0a"]],
];

function svg([id, group, metal, face]) {
  const [rim, inner] = SHAPES[group];
  const [m0, m1, m2] = METAL[metal];
  const icon = ICONS[id.replace(/^collection-/, "")];
  if (!icon) throw new Error("no icon for " + id);
  const ribbon = group === "Collections"
    ? `<path fill="${face[1]}" stroke="${m2}" stroke-width="2" d="M36 92l-8 24 14-6 8 10 6-22zM84 92l8 24-14-6-8 10-6-22z"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
<defs>
<linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m0}"/><stop offset=".45" stop-color="${m1}"/><stop offset="1" stop-color="${m2}"/></linearGradient>
<radialGradient id="f" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="${face[0]}"/><stop offset="1" stop-color="${face[1]}"/></radialGradient>
<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".35"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="c"><path d="${inner}"/></clipPath>
<filter id="d" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="1.6" flood-color="#000" flood-opacity=".45"/></filter>
</defs>
${ribbon}<path d="${rim}" fill="url(#m)" stroke="${m2}" stroke-width="1.5"/>
<path d="${inner}" fill="url(#f)" stroke="${m2}" stroke-width="2"/>
<g clip-path="url(#c)"><circle cx="60" cy="60" r="34" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="10"/></g>
<g filter="url(#d)">${icon}</g>
<path d="${inner}" fill="url(#s)"/>
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
const hash = crypto.createHash("sha256");
for (const b of BADGES) { const body = svg(b); hash.update(body); fs.writeFileSync(path.join(OUT, b[0] + ".svg"), body); }
// Cache-busting version for the badge URLs (app/site/engage/badge-art.ts).
fs.writeFileSync(path.resolve("app/site/engage/badge-art.ts"),
  `// Generated by scripts/site/make-badges.mjs. Collectible badge art: public/site/img/badges/<mission id>.svg\n` +
  `export const BADGE_ART_V = "${hash.digest("hex").slice(0, 10)}";\n` +
  `export const BADGE_IDS: readonly string[] = ${JSON.stringify(BADGES.map((b) => b[0]))};\n` +
  `export const badgeArt = (id: string) => (BADGE_IDS.includes(id) ? \`/site/img/badges/\${id}.svg?v=\${BADGE_ART_V}\` : null);\n`);
console.log("wrote", BADGES.length, "badges to", OUT);
