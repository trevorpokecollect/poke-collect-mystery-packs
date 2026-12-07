// Cardbit collectible badge art (Trevor, Dec 1 2026; premium medal pass Dec 1 PM): one original SVG per Missions
// badge, written to public/site/img/badges/<mission id>.svg. Struck-metal medals: bevelled metal rim with a stepped
// lip, guilloché or sunburst enamel face with inner shadow, embossed metal pictogram lit from the top left, gloss,
// laurels (gold/holo milestones) or ribbon tails (collections), sparkles on gold and holo. Original shapes and
// pictograms only: no Pokémon artwork, sprites, Poké Ball or Pokédex device imagery.
// Run: node scripts/site/make-badges.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const OUT = path.resolve("public/site/img/badges");
const C = 80; // 160x160 viewBox, medal centred at (80,80)

// [highlight, mid, deep, reflection band]
const METAL = {
  bronze: ["#ffe0bd", "#d4874a", "#5e2c0e", "#f7b783"],
  silver: ["#ffffff", "#c5d0d8", "#4d5b66", "#eef4f8"],
  gold: ["#fff6d2", "#f2b947", "#7a4608", "#ffe28c"],
  holo: ["#f4fffe", "#7fe9f0", "#3b3fc9", "#ffd6f5"],
};
const HOLO_RIM = ["#b9fbff", "#8fd3ff", "#c9a6ff", "#ffb3e8", "#fff1a6", "#a8ffd8", "#8fd3ff", "#4a4fd6"];

const pt = (r, deg, cx = C, cy = C) => { const a = (deg * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
const f2 = (n) => n.toFixed(2);
const poly = (n, r, rot = -90) => "M" + Array.from({ length: n }, (_, i) => pt(r, rot + (360 / n) * i).map(f2).join(" ")).join("L") + "Z";
const circle = (r) => `M${C - r} ${C}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 -${2 * r} 0Z`;
const seal = (ro, ri, n) => "M" + Array.from({ length: n * 2 }, (_, i) => pt(i % 2 ? ri : ro, -90 + (180 / n) * i).map(f2).join(" ")).join("L") + "Z";
const shield = (s) => {
  const k = s / 50, p = (x, y) => `${f2(C + (x - 60) * k)} ${f2(C + 2 + (y - 60) * k)}`;
  return `M${p(60, 10)}L${p(104, 23)}C${p(104, 64)} ${p(90, 94)} ${p(60, 111)}C${p(30, 94)} ${p(16, 64)} ${p(16, 23)}Z`;
};
// [outer rim, lip, face, studs?]
const SHAPES = {
  Collections: [poly(6, 64), poly(6, 57), poly(6, 51), false],
  "Pokédex": [seal(66, 59, 24), circle(54), circle(48), true],
  Packs: [shield(60), shield(53), shield(47), false],
  Daily: [circle(63), circle(56), circle(50), true],
  Vault: [poly(8, 64, -67.5), poly(8, 57, -67.5), poly(8, 51, -67.5), false],
};
const ICON_SCALE = { Collections: 1.08, "Pokédex": 1.05, Packs: 1.0, Daily: 1.08, Vault: 1.08 };

// Original pictograms, drawn around (60,60) inside ~56px.
const W = 'fill="#fff"'; // #fff becomes the embossed metal paint (url(#ig)) in svg()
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
  // ---- Dec 4 2026 expansion (more missions, badges and Pokédex achievements) ----
  // Pack wrapper with a glyph on it: each pack type gets its own mark (Mystery ?, Booster fan, Gold bar, Japanese blossom, Wildcard star).
  "pack-mystery": pack(`<path fill="none" stroke="#0007" stroke-width="6" stroke-linecap="round" d="M53 56a8 8 0 1 1 11 7c-3 2-4 3-4 7"/><circle cx="60" cy="80" r="3.6" fill="#0007"/>`),
  "pack-booster": pack([-16, -8, 0, 8, 16].map((r) => `<rect x="54" y="54" width="12" height="20" rx="2" fill="#0006" stroke="#fff" stroke-width="1.2" transform="rotate(${r} 60 82)"/>`).join("")),
  "pack-gold": pack(`<path fill="#ffd84a" stroke="#0005" stroke-width="1.5" d="M46 78l6-16h16l6 16z"/><path fill="#fff6" d="M52 62h16l-2 5H54z"/>`),
  "pack-japanese": pack(blossom("translate(60 68) scale(.42) translate(-60 -60)", "#ff9ed2")),
  "pack-wildcard": pack(`<path fill="#c77dff" stroke="#0005" stroke-width="1.5" d="M60 52l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z"/>`),
  "pack-sampler": [-36, -18, 0, 18, 36].map((r, i) => `<g transform="rotate(${r} 60 110)"><rect x="51" y="30" width="18" height="30" rx="3" ${W}/><rect x="51" y="30" width="18" height="6" fill="${["#4d63ff", "#46c0ff", "#ffd84a", "#ff7aa8", "#c77dff"][i]}"/></g>`).join("") + `<path ${S} d="M40 84c12 8 28 8 40 0"/>`,
  gem: `<path fill="#fff" d="M40 46l10-14h20l10 14-20 44z"/><path fill="#0003" d="M40 46h40L60 90zM50 32l10 14 10-14z"/><path fill="none" stroke="#fff" stroke-width="2" d="M40 46h40M50 32l10 14 10-14"/>`,
  hourglass: `<path ${W} d="M40 28h40v6c0 12-12 18-14 26 2 8 14 14 14 26v6H40v-6c0-12 12-18 14-26-2-8-14-14-14-26z"/><path fill="#0005" d="M48 84c2-8 10-12 12-16 2 4 10 8 12 16zM50 38h20c-2 6-8 10-10 14-2-4-8-8-10-14z"/>`,
  blossom: blossom(),
  wheel: `<circle cx="60" cy="62" r="28" fill="none" stroke="#fff" stroke-width="6"/>${Array.from({ length: 8 }, (_, i) => `<path fill="#fff" opacity="${i % 2 ? 0.5 : 0.95}" d="M60 62L${(60 + 24 * Math.cos((i * 45 - 90) * Math.PI / 180)).toFixed(1)} ${(62 + 24 * Math.sin((i * 45 - 90) * Math.PI / 180)).toFixed(1)}A24 24 0 0 1 ${(60 + 24 * Math.cos(((i + 1) * 45 - 90) * Math.PI / 180)).toFixed(1)} ${(62 + 24 * Math.sin(((i + 1) * 45 - 90) * Math.PI / 180)).toFixed(1)}z"/>`).join("")}<path fill="#fff" d="M52 24h16l-8 14z"/><circle cx="60" cy="62" r="6" fill="#0006"/>`,
  // Dec 2026 holiday event: original Santa hat (red cone, ivory trim and pom).
  "santa-hat": `<path fill="#e8424f" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" d="M34 78c2-22 12-40 30-46 10-3 20 2 24 12 2 6 2 12 0 16-3-6-8-9-13-8 4 8 6 18 6 26z"/><path fill="#0003" d="M64 32c10-3 20 2 24 12 2 6 2 12 0 16-3-6-8-9-13-8-2-8-6-15-11-20z"/><rect x="28" y="74" width="60" height="16" rx="8" fill="#fff"/><path fill="none" stroke="#0002" stroke-width="2" d="M34 82h48"/><circle cx="88" cy="62" r="9" fill="#fff"/>`,
  "holiday-tree": `<path fill="#3fbf6a" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" d="M60 30l16 20h-8l14 18h-9l15 20H32l15-20h-9l14-18h-8z"/><rect x="54" y="88" width="12" height="10" rx="2" fill="#8a5a2b" stroke="#fff" stroke-width="2"/><path fill="#ffd84a" stroke="#fff" stroke-width="1.5" d="M60 16l3 7 7 .6-5.4 4.6 1.7 7-6.3-3.8-6.3 3.8 1.7-7L50 23.6l7-.6z"/><g stroke="#fff" stroke-width="1.2"><circle cx="54" cy="52" r="4" fill="#ff5466"/><circle cx="68" cy="62" r="4" fill="#ffd84a"/><circle cx="50" cy="72" r="4" fill="#5fc3f2"/><circle cx="72" cy="80" r="4" fill="#ff5466"/><circle cx="60" cy="40" r="3.5" fill="#5fc3f2"/></g>`,
  "wheel-star": `<circle cx="60" cy="62" r="28" fill="none" stroke="#fff" stroke-width="6"/><path fill="#ffd84a" stroke="#fff" stroke-width="2" d="M60 42l6 13 14 1-11 9 4 14-13-8-13 8 4-14-11-9 14-1z"/><path fill="#fff" d="M52 24h16l-8 14z"/>`,
  rank: `<path ${W} d="M34 52l26-16 26 16v10L60 46 34 62z"/><path ${W} d="M34 70l26-16 26 16v10L60 64 34 80z"/><path fill="#fff" d="M60 82l4 8 9 1-7 6 2 8-8-4-8 4 2-8-7-6 9-1z" opacity=".9"/>`,
  safe: `<rect x="32" y="32" width="56" height="56" rx="8" ${W}/><circle cx="60" cy="60" r="15" fill="#0005"/><circle cx="60" cy="60" r="9" fill="none" stroke="#fff" stroke-width="3"/><path stroke="#fff" stroke-width="3" stroke-linecap="round" d="M60 45v6M60 69v6M45 60h6M69 60h6"/><rect x="30" y="42" width="5" height="10" rx="2" fill="#0006"/><rect x="30" y="68" width="5" height="10" rx="2" fill="#0006"/>`,
  coins: [0, 1, 2].map((i) => `<ellipse cx="${48 + i * 4}" cy="${80 - i * 14}" rx="20" ry="8" fill="#fff" stroke="#0005" stroke-width="2"/><path fill="#fff" stroke="#0005" stroke-width="2" d="M${28 + i * 4} ${80 - i * 14}v6a20 8 0 0 0 40 0v-6"/>`).reverse().join("") + `<path fill="#ffd84a" d="M80 30l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>`,
  // Collector Milestones (Dec 6 2026): Free Shipment parcel, Top-Up Boost coin + arrow, Collector Ring.
  ship: `<path ${W} d="M30 48l30-14 30 14v32L60 94 30 80z"/><path fill="#0004" d="M60 62v32l30-14V48z"/><path fill="none" stroke="#0006" stroke-width="2.5" stroke-linejoin="round" d="M30 48l30 14 30-14M60 62v32"/><path fill="#ffd84a" stroke="#fff" stroke-width="1.6" d="M44 41l30 14v10l-7-3v-10L37 38z"/><path fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" d="M14 56h10M10 66h12M16 76h8"/>`,
  boost: `<ellipse cx="54" cy="80" rx="22" ry="9" fill="#fff" stroke="#0005" stroke-width="2"/><path fill="#fff" stroke="#0005" stroke-width="2" d="M32 80v-8a22 9 0 0 0 44 0v8a22 9 0 0 1-44 0z"/><ellipse cx="54" cy="72" rx="22" ry="9" fill="#fff" stroke="#0005" stroke-width="2"/><path fill="#ffd84a" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" d="M80 24l16 18h-9v22h-14V42h-9z"/>`,
  "ring-medal": `<circle cx="60" cy="64" r="24" fill="none" stroke="#fff" stroke-width="9"/><circle cx="60" cy="64" r="24" fill="none" stroke="#0005" stroke-width="1.5"/><path fill="#7ff6ff" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" d="M60 26l10 10-10 12-10-12z"/><path fill="#fff" opacity=".7" d="M60 26l-10 10h10z"/>`,
  gift: `<rect x="32" y="52" width="56" height="38" rx="4" ${W}/><rect x="28" y="40" width="64" height="14" rx="3" ${W}/><path fill="#0005" d="M56 40h8v50h-8z"/><path fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" d="M60 40c-6-12-20-14-20-5 0 6 10 5 20 5zm0 0c6-12 20-14 20-5 0 6-10 5-20 5z"/>`,
  bag: `<path ${W} d="M36 46h48l-4 44H40z"/><path fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" d="M48 50v-8a12 12 0 0 1 24 0v8"/><rect x="50" y="60" width="20" height="16" rx="2" fill="#0005" transform="rotate(-8 60 68)"/>`,
  spark: `<path fill="#fff" d="M60 26c3 20 9 28 30 34-21 6-27 14-30 34-3-20-9-28-30-34 21-6 27-14 30-34z"/><path fill="#ffd84a" d="M86 28c1 6 3 8 9 10-6 2-8 4-9 10-1-6-3-8-9-10 6-2 8-4 9-10z"/>`,
  ticket: `<path ${W} transform="rotate(-14 60 60)" d="M30 42h60v10a8 8 0 0 0 0 16v10H30V68a8 8 0 0 0 0-16z"/><path transform="rotate(-14 60 60)" fill="none" stroke="#0006" stroke-width="2.5" stroke-dasharray="4 3" d="M72 44v32"/><path transform="rotate(-14 60 60)" fill="#0006" d="M50 52l3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z"/>`,
  people: `<g ${W}><circle cx="46" cy="46" r="10"/><path d="M28 84c0-14 8-22 18-22s18 8 18 22z"/><circle cx="74" cy="46" r="10" opacity=".75"/><path d="M58 84c1-14 7-22 16-22 10 0 18 8 18 22z" opacity=".75"/></g>`,
  "people-plus": `<g ${W}><circle cx="50" cy="46" r="11"/><path d="M28 86c0-15 9-24 22-24s22 9 22 24z"/></g><path ${S} d="M84 40v20M74 50h20"/>`,
  squad: `<g ${W}><circle cx="60" cy="42" r="10"/><path d="M42 80c0-14 8-22 18-22s18 8 18 22z"/><circle cx="36" cy="52" r="8" opacity=".7"/><path d="M22 86c0-11 6-17 14-17 5 0 9 2 11 6-3 3-5 7-5 11z" opacity=".7"/><circle cx="84" cy="52" r="8" opacity=".7"/><path d="M98 86c0-11-6-17-14-17-5 0-9 2-11 6 3 3 5 7 5 11z" opacity=".7"/></g>`,
  at: `<circle cx="60" cy="60" r="12" fill="none" stroke="#fff" stroke-width="6"/><path fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" d="M72 52v12c0 6 4 9 8 9 6 0 9-7 9-14a29 29 0 1 0-12 24"/>`,
  portrait: `<rect x="34" y="30" width="52" height="60" rx="10" fill="none" stroke="#fff" stroke-width="6"/><circle cx="60" cy="54" r="10" fill="#fff"/><path fill="#fff" d="M42 82c2-10 9-15 18-15s16 5 18 15z"/>`,
  swap: `<rect x="30" y="36" width="24" height="34" rx="3" ${W} transform="rotate(-10 42 53)"/><rect x="66" y="50" width="24" height="34" rx="3" ${W} transform="rotate(10 78 67)"/><path ${St("#fff", 4)} d="M52 30c10-6 22-4 28 6"/><path fill="#fff" d="M84 30l-2 12-9-6z"/><path ${St("#fff", 4)} d="M68 90c-10 6-22 4-28-6"/><path fill="#fff" d="M36 90l2-12 9 6z"/>`,
  bubble: `<path ${W} d="M30 40a10 10 0 0 1 10-10h40a10 10 0 0 1 10 10v26a10 10 0 0 1-10 10H54l-16 14v-14h-0a8 8 0 0 1-8-8z"/><g fill="#0006"><circle cx="46" cy="53" r="4"/><circle cx="60" cy="53" r="4"/><circle cx="74" cy="53" r="4"/></g>`,
  smile: `<circle cx="60" cy="60" r="28" ${W}/><g fill="#0006"><ellipse cx="50" cy="54" rx="4" ry="5"/><ellipse cx="70" cy="54" rx="4" ry="5"/></g><path fill="none" stroke="#0006" stroke-width="5" stroke-linecap="round" d="M46 68c8 9 20 9 28 0"/><path fill="#ff9ed2" d="M88 28l3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z"/>`,
  link: `<g fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"><path d="M56 68l-6 6a12 12 0 0 1-17-17l10-10a12 12 0 0 1 17 0"/><path d="M64 52l6-6a12 12 0 0 1 17 17L77 73a12 12 0 0 1-17 0"/><path d="M52 68l16-16" stroke-width="5"/></g>`,
  camera: `<rect x="30" y="38" width="60" height="46" rx="12" fill="none" stroke="#fff" stroke-width="6"/><circle cx="60" cy="61" r="12" fill="none" stroke="#fff" stroke-width="6"/><circle cx="79" cy="48" r="4" fill="#fff"/>`,
  thumb: `<path ${W} d="M34 56h12v32H34z"/><path ${W} d="M50 88V56l12-22c4-2 9 1 8 6l-3 14h16a6 6 0 0 1 6 7l-5 22a6 6 0 0 1-6 5z"/>`,
  headset: `<path fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" d="M34 70V60a26 26 0 0 1 52 0v10"/><rect x="28" y="62" width="14" height="24" rx="6" ${W}/><rect x="78" y="62" width="14" height="24" rx="6" ${W}/><path ${St("#fff", 4)} d="M85 86c0 6-6 8-14 8"/>`,
  pin: `<path ${W} d="M60 92S36 66 36 50a24 24 0 0 1 48 0c0 16-24 42-24 42z"/><circle cx="60" cy="50" r="9" fill="#0006"/>`,
  trophy: `<path ${W} d="M42 30h36v18a18 18 0 0 1-36 0z"/><path fill="none" stroke="#fff" stroke-width="5" d="M42 36H32c0 12 6 18 12 18M78 36h10c0 12-6 18-12 18"/><path ${W} d="M54 64h12v12h8v8H46v-8h8z"/><path fill="#0005" d="M60 36l3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z"/>`,
  trio: `<g transform="translate(-20 6)">${gemSm("#4aa8ff")}</g><g transform="translate(20 6)">${gemSm("#ff7a6b")}</g><g transform="translate(0 -14)">${gemSm("#ffd84a")}</g>`,
  duo: `<g transform="translate(-13 0)">${gemSm("#ff7aa8")}</g><g transform="translate(13 0)">${gemSm("#4aa8ff")}</g>`,
  blocks: `<g ${W}><rect x="34" y="62" width="24" height="24" rx="3"/><rect x="62" y="62" width="24" height="24" rx="3"/><rect x="48" y="34" width="24" height="24" rx="3"/></g><g fill="#0006"><circle cx="42" cy="74" r="2.5"/><circle cx="50" cy="74" r="2.5"/><circle cx="74" cy="70" r="2.5"/><circle cx="74" cy="78" r="2.5"/><circle cx="60" cy="46" r="2.5"/><circle cx="54" cy="46" r="2.5"/><circle cx="66" cy="46" r="2.5"/></g>`,
  swords: `<g transform="rotate(40 60 60)"><path ${W} d="M57 22h6v52h-6z"/><path ${W} d="M46 74h28v6H46z"/><path ${W} d="M57 80h6v14h-6z"/></g><g transform="rotate(-40 60 60)"><path ${W} d="M57 22h6v52h-6z"/><path ${W} d="M46 74h28v6H46z"/><path ${W} d="M57 80h6v14h-6z"/></g>`,
  wind: `<g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"><path d="M28 48h40a10 10 0 1 0-10-10"/><path d="M28 64h52a10 10 0 1 1-10 10"/><path d="M28 80h24"/></g>`,
  "flame-bolt": `<path fill="#fff" d="M60 28a32 32 0 0 0 0 64 16 16 0 0 1 0-32 16 16 0 0 0 0-32z"/><path fill="#0005" d="M60 28a32 32 0 0 1 0 64 16 16 0 0 1 0-32 16 16 0 0 0 0-32z"/><path fill="#ffd84a" d="M64 72l-8 14 3-10h-6l7-12-2 8z"/><path fill="#ff7a3d" d="M58 38c3 5 7 7 7 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 4z"/>`,
  tree: `<path ${W} d="M57 92V62h6v30z"/><circle cx="60" cy="48" r="20" fill="#fff"/><circle cx="44" cy="58" r="12" fill="#fff"/><circle cx="76" cy="58" r="12" fill="#fff"/><path fill="#0004" d="M50 46c4-6 10-8 16-6"/>`,
  totem: `<path ${W} d="M40 30h40v60H40z"/><g fill="#0006"><path d="M46 40h10v8H46zM64 40h10v8H64z"/><path d="M50 58h20l-4 8h-12z"/><path d="M46 74h28v4H46z"/></g><path ${W} d="M30 34l10 6v10l-10-4zM90 34l-10 6v10l10-4z"/>`,
  "sun-moon": `<circle cx="48" cy="58" r="16" fill="#ffd84a"/>${Array.from({ length: 8 }, (_, i) => { const a = i * 45 * Math.PI / 180; return `<path stroke="#ffd84a" stroke-width="4" stroke-linecap="round" d="M${(48 + 21 * Math.cos(a)).toFixed(1)} ${(58 + 21 * Math.sin(a)).toFixed(1)}L${(48 + 27 * Math.cos(a)).toFixed(1)} ${(58 + 27 * Math.sin(a)).toFixed(1)}"/>`; }).join("")}<path fill="#fff" d="M80 40a20 20 0 1 0 6 34 16 16 0 1 1-6-34z"/>`,
  "sword-shield": `<path ${W} d="M62 34l24 8c0 22-8 38-24 46-16-8-24-24-24-46z" opacity=".85"/><g transform="rotate(-30 52 60)"><path fill="#fff" stroke="#0005" stroke-width="1.5" d="M49 22h6v48h-6z"/><path fill="#fff" stroke="#0005" stroke-width="1.5" d="M40 70h24v5H40zM49 75h6v14h-6z"/></g>`,
  tablets: [0, 1, 2, 3].map((i) => `<rect x="${27 + i * 17}" y="${36 + (i % 2) * 8}" width="14" height="40" rx="7" ${W}/><path fill="#0006" d="M${31 + i * 17} ${48 + (i % 2) * 8}h6v4h-6zM${31 + i * 17} ${58 + (i % 2) * 8}h6v4h-6z"/>`).join(""),
  wheels: `<circle cx="42" cy="68" r="16" fill="none" stroke="#fff" stroke-width="6"/><circle cx="80" cy="68" r="16" fill="none" stroke="#fff" stroke-width="6"/><path ${S} d="M42 68l14-24h18l6 24M56 44l-14 24"/><circle cx="42" cy="68" r="4" fill="#fff"/><circle cx="80" cy="68" r="4" fill="#fff"/>`,
  "myth-star": `<path fill="#fff" d="M60 24l9 25 26 1-20 16 7 26-22-15-22 15 7-26-20-16 26-1z"/><circle cx="60" cy="58" r="8" fill="#ff9ed2"/><path fill="#fff" d="M92 30l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z"/>`,
  "crown-wing": `<path ${W} d="M40 46l-4-16 12 8 12-12 12 12 12-8-4 16z"/><path ${W} d="M30 92c4-20 18-34 44-40-4 6-6 10-4 16-6 0-9 2-11 6 4 0 7 2 8 5-12 0-24 5-37 13z"/>`,
  mountain: `<path ${W} d="M24 88l24-40 10 14 10-22 28 48z"/><path fill="#0005" d="M58 62l10-22 6 12-8 4z"/><path fill="#fff" d="M44 56l4-8 4 6-4 2z" opacity=".6"/>`,
  fin: `<path ${W} d="M30 80c18-2 30-14 38-46 10 20 16 34 24 46z"/><path ${St("#fff", 5)} d="M24 90c8-5 14-5 22 0s14 5 22 0 14-5 22 0"/>`,
  bolt: `<path ${W} d="M66 26L40 64h16l-8 30 32-40H64l10-28z"/>`,
  shell: `<path fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" d="M60 60a4 4 0 0 1 8 0 10 10 0 0 1-18 0 16 16 0 0 1 30 0 22 22 0 0 1-42 0 28 28 0 0 1 54 0"/><path ${S} d="M32 60h56" opacity=".5"/>`,
  wave: `<path ${W} d="M26 78c8-28 30-44 58-44-12 6-18 14-18 22 8-6 16-6 22 0-14 2-22 10-22 22z"/><path ${St("#fff", 5)} d="M24 92c8-5 14-5 22 0s14 5 22 0 14-5 22 0"/>`,
  moon: `<path fill="#fff" d="M66 30a28 28 0 1 0 22 44 22 22 0 1 1-22-44z"/><path fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" d="M72 34h12l-12 12h12M82 52h8l-8 8h8"/>`,
  paw: `<g ${W}><ellipse cx="60" cy="72" rx="16" ry="13"/><ellipse cx="40" cy="54" rx="7" ry="9"/><ellipse cx="52" cy="40" rx="7" ry="9"/><ellipse cx="68" cy="40" rx="7" ry="9"/><ellipse cx="80" cy="54" rx="7" ry="9"/></g><path fill="none" stroke="#7fe9f0" stroke-width="3" stroke-linecap="round" d="M30 40a34 34 0 0 1 10-12M90 40a34 34 0 0 0-10-12"/>`,
  "heart-gem": `<path ${W} d="M60 90L34 64a15 15 0 0 1 26-20 15 15 0 0 1 26 20z"/><path fill="#ff6b98" d="M60 56l9 9-9 12-9-12z"/>`,
};

function pack(glyph) {
  return `<path ${W} d="M42 30h36v56a4 4 0 0 1-4 4H46a4 4 0 0 1-4-4z"/><path fill="#fff" d="M42 30l4-6 4 6 4-6 4 6 4-6 4 6 4-6 4 6 4-6 4 6"/><path fill="none" stroke="#0006" stroke-width="3" stroke-dasharray="4 3" d="M42 42h36"/>` + glyph;
}
function blossom(t = "", c = "#fff") {
  return `<g transform="${t}">${[0, 72, 144, 216, 288].map((r) => `<path fill="${c}" transform="rotate(${r} 60 60)" d="M60 58c-12-6-14-22-6-30 2 4 4 5 6 5s4-1 6-5c8 8 6 24-6 30z"/>`).join("")}<circle cx="60" cy="60" r="6" fill="#ffd84a"/></g>`;
}
function gemSm(c) {
  return `<path fill="${c}" stroke="#fff" stroke-width="2" d="M48 52l6-8h12l6 8-12 26z"/><path fill="#fff5" d="M48 52h24l-12 26z"/>`;
}

// [id, group, metal, enamel colors (light, deep), icon key (default: id without "collection-"), plaque text]
const BADGES = [
  ["first-pack", "Packs", "bronze", ["#4d63ff", "#121a5c"]],
  ["packs-10", "Packs", "silver", ["#4d63ff", "#121a5c"]],
  ["packs-50", "Packs", "gold", ["#4d63ff", "#121a5c"]],
  ["legendary-1", "Packs", "silver", ["#9a5cf0", "#22094d"]],
  ["legendary-5", "Packs", "gold", ["#9a5cf0", "#22094d"]],
  ["streak-7", "Daily", "silver", ["#ff8f45", "#6b1a06"]],
  ["streak-30", "Daily", "gold", ["#ff8f45", "#6b1a06"]],
  ["first-ship", "Vault", "bronze", ["#22c4a6", "#063d36"]],
  ["sellback-10", "Vault", "silver", ["#22c4a6", "#063d36"]],
  ["want-1", "Vault", "bronze", ["#ff6b98", "#5c0d2a"]],
  ["dex-25", "Pokédex", "bronze", ["#12d3cd", "#06323f"]],
  ["dex-100", "Pokédex", "silver", ["#12d3cd", "#06323f"]],
  ["dex-250", "Pokédex", "holo", ["#12d3cd", "#06323f"]],
  ["collection-eeveelutions", "Collections", "gold", ["#c28652", "#341b0b"]],
  ["collection-kanto-starters", "Collections", "gold", ["#46c077", "#0d3321"]],
  ["collection-pikachu-line", "Collections", "silver", ["#f5c724", "#5c3d00"]],
  ["collection-legendary-birds", "Collections", "gold", ["#4796ff", "#0b2259"]],
  ["collection-legendary-beasts", "Collections", "gold", ["#d4603f", "#3f1208"]],
  ["collection-tower-duo", "Collections", "silver", ["#ec6464", "#33102a"]],
  ["collection-weather-trio", "Collections", "gold", ["#33b3d9", "#0a2742"]],
  ["collection-mew-mewtwo", "Collections", "holo", ["#e07ae4", "#360f48"]],
  ["collection-gengar-line", "Collections", "silver", ["#8a5ce0", "#170c30"]],
  ["collection-dragonite-line", "Collections", "gold", ["#f09a42", "#381a06"]],
  ...EXPANSION(),
];

// Dec 4 2026 expansion. Tiered badges reuse their family's pictogram with a struck number plaque; metals climb with the tier.
function EXPANSION() {
  const PACK = ["#4d63ff", "#121a5c"], PULL = ["#9a5cf0", "#22094d"], EPIC = ["#d05ce0", "#3a0c45"], DAILY = ["#ff8f45", "#6b1a06"], SPIN = ["#ffb65c", "#5a2a04"];
  const LEVEL = ["#46c0ff", "#0b2a4d"], VAULT = ["#22c4a6", "#063d36"], WANT = ["#ff6b98", "#5c0d2a"], SHOP = ["#f5c724", "#4d3300"], SOCIAL = ["#7a8cff", "#1a1f5c"];
  const FOLLOW = ["#ff7aa8", "#4d0f2a"], DEX = ["#12d3cd", "#06323f"], REGION = ["#5fd67a", "#0c3a1c"];
  const tier = (i, n) => (i >= n - 1 && n > 2 ? "holo" : i >= Math.ceil(n * 0.6) ? "gold" : i >= Math.ceil(n * 0.3) ? "silver" : "bronze");
  const fmtN = (x) => (x >= 1000 ? x / 1000 + "K" : String(x));
  const out = [];
  const add = (id, group, metal, face, icon, plaque) => out.push([id, group, metal, face, icon, plaque]);
  // Packs
  [[25, "silver"], [100, "gold"], [250, "gold"], [500, "holo"], [1000, "holo"]].forEach(([n, m]) => add(`packs-${n}`, "Packs", m, PACK, n === 25 ? "packs-10" : "packs-50", fmtN(n)));
  [["cobalt", "mystery", ["#4d63ff", "#121a5c"]], ["prism", "booster", ["#46c0ff", "#0b2a4d"]], ["gold", "gold", ["#f5c724", "#4d3300"]], ["ember", "japanese", ["#ff7aa8", "#4d0f2a"]], ["amethyst", "wildcard", ["#a46cff", "#24104d"]]]
    .forEach(([id, key, face]) => add(`open-${id}`, "Packs", "bronze", face, `pack-${key}`));
  add("pack-sampler", "Packs", "gold", PACK, "pack-sampler");
  add("booster-10", "Packs", "silver", ["#46c0ff", "#0b2a4d"], "pack-booster", "10");
  add("gold-10", "Packs", "gold", ["#f5c724", "#4d3300"], "pack-gold", "10");
  add("japanese-10", "Packs", "silver", ["#ff7aa8", "#4d0f2a"], "pack-japanese", "10");
  // Pulls (shield, like packs)
  add("epic-1", "Packs", "bronze", EPIC, "gem");
  add("epic-10", "Packs", "silver", EPIC, "gem", "10");
  add("legendary-25", "Packs", "holo", PULL, "legendary-5", "25");
  add("vintage-1", "Packs", "bronze", ["#c9a36b", "#3a260c"], "hourglass");
  add("vintage-10", "Packs", "gold", ["#c9a36b", "#3a260c"], "hourglass", "10");
  add("japanese-pulls-25", "Packs", "gold", ["#ff7aa8", "#4d0f2a"], "blossom", "25");
  // Daily
  [[3, "bronze"], [14, "silver"], [60, "gold"], [100, "holo"]].forEach(([n, m]) => add(`streak-${n}`, "Daily", m, DAILY, "streak-7", String(n)));
  add("spins-10", "Daily", "bronze", SPIN, "wheel", "10");
  add("spins-100", "Daily", "gold", SPIN, "wheel", "100");
  add("spin-card", "Daily", "silver", SPIN, "wheel-star");
  // Limited: Dec 2026 holiday event (25 paid packs by Dec 31). Never sold.
  add("winter-santa-hat-2026", "Packs", "holo", ["#e8424f", "#4a0b12"], "santa-hat", "25");
  add("winter-full-tree-2026", "Packs", "holo", ["#3fbf6a", "#0b3a1c"], "holiday-tree", "12");
  [5, 10, 20, 30, 40, 50].forEach((n, i) => add(`level-${n}`, "Daily", tier(i, 6), LEVEL, "rank", "LV " + n));
  // Vault
  add("ship-5", "Vault", "silver", VAULT, "first-ship", "5");
  add("ship-25", "Vault", "gold", VAULT, "first-ship", "25");
  add("sellback-1", "Vault", "bronze", VAULT, "sellback-10", "1");
  add("sellback-50", "Vault", "gold", VAULT, "sellback-10", "50");
  add("sellback-250", "Vault", "holo", VAULT, "sellback-10", "250");
  add("vault-25", "Vault", "silver", VAULT, "safe", "25");
  add("vault-100", "Vault", "gold", VAULT, "safe", "100");
  add("want-10", "Vault", "silver", WANT, "want-1", "10");
  // Shop
  add("topup-1", "Vault", "bronze", SHOP, "coins");
  add("single-1", "Vault", "bronze", SHOP, "bag");
  add("singles-10", "Vault", "silver", SHOP, "bag", "10");
  add("sparkshop-1", "Vault", "silver", SHOP, "spark");
  add("pass-1", "Vault", "gold", ["#46e0ff", "#0b2a4d"], "ticket");
  add("referral-1", "Vault", "silver", SHOP, "people-plus");
  add("referral-5", "Vault", "gold", SHOP, "people-plus", "5");
  // Community + Follow (round medal like Daily)
  add("username", "Daily", "bronze", SOCIAL, "at");
  add("icon", "Daily", "bronze", SOCIAL, "portrait");
  add("friend-1", "Daily", "bronze", SOCIAL, "people");
  add("friends-5", "Daily", "silver", SOCIAL, "squad", "5");
  add("trade-1", "Daily", "bronze", SOCIAL, "swap");
  add("trades-10", "Daily", "gold", SOCIAL, "swap", "10");
  add("chat-10", "Daily", "bronze", SOCIAL, "bubble", "10");
  add("chat-100", "Daily", "silver", SOCIAL, "bubble", "100");
  add("react-10", "Daily", "bronze", SOCIAL, "smile", "10");
  add("discord-link", "Daily", "silver", SOCIAL, "link");
  add("follow-instagram", "Daily", "bronze", FOLLOW, "camera");
  add("follow-facebook", "Daily", "bronze", FOLLOW, "thumb");
  add("join-discord", "Daily", "bronze", FOLLOW, "headset");
  add("whatnot-bonus", "Daily", "gold", SHOP, "gift");
  // Weekly winners (Dec 6 2026): Leaderboard Top 10 / #1 and Pull of the Week.
  add("lb-top10", "Daily", "silver", SOCIAL, "trophy", "10");
  add("lb-champion", "Daily", "gold", SOCIAL, "trophy", "1");
  add("potw-win", "Daily", "holo", SOCIAL, "trophy", "POTW");
  // Pokédex milestones
  [[1, "bronze", "dex-25"], [10, "bronze", "dex-25"], [50, "silver", "dex-25"], [151, "gold", "dex-100"], [400, "gold", "dex-250"], [500, "gold", "dex-250"], [750, "holo", "dex-250"], [1025, "holo", "dex-250"]]
    .forEach(([n, m, icon]) => add(`dex-${n}`, "Pokédex", m, DEX, icon, n === 1025 ? "ALL" : String(n)));
  // Regions: explorer pin (silver) and champion trophy (holo) per generation
  ["KANTO", "JOHTO", "HOENN", "SINNOH", "UNOVA", "KALOS", "ALOLA", "GALAR", "PALDEA"].forEach((r, i) => {
    add(`gen-${i + 1}-25`, "Pokédex", "silver", REGION, "pin", r);
    add(`gen-${i + 1}-all`, "Pokédex", "holo", REGION, "trophy", r);
  });
  // Collections
  const starters = [["johto", ["#e0b04a", "#3d2a06"]], ["hoenn", ["#46c077", "#0d3321"]], ["sinnoh", ["#5a8cff", "#0b1f59"]], ["unova", ["#d9d9e0", "#2a2a33"]], ["kalos", ["#4796ff", "#0b2259"]], ["alola", ["#ff9a5a", "#4d1f06"]], ["galar", ["#c45cff", "#2a0c45"]], ["paldea", ["#ff5a6e", "#4d0c16"]]];
  starters.forEach(([r, face]) => add(`collection-${r}-starters`, "Collections", "gold", face, "kanto-starters", r.toUpperCase()));
  const C = (id, metal, face, icon, plaque) => add(`collection-${id}`, "Collections", metal, face, icon, plaque);
  C("lake-guardians", "silver", ["#ff8fc8", "#3d0c2a"], "trio");
  C("creation-trio", "holo", ["#7a6cff", "#140c45"], "trio");
  C("eon-duo", "gold", ["#ff7aa8", "#2a0c45"], "duo");
  C("regi-titans", "gold", ["#a8a29a", "#2a2620"], "blocks");
  C("swords-of-justice", "gold", ["#4aa8ff", "#0b2259"], "swords");
  C("forces-of-nature", "gold", ["#5fd6b0", "#0c3a2c"], "wind");
  C("tao-trio", "holo", ["#8a9ab3", "#141a26"], "flame-bolt");
  C("kalos-legends", "gold", ["#46c0ff", "#3a0c1a"], "tree");
  C("island-guardians", "gold", ["#ffb65c", "#4d2604"], "totem");
  C("sun-moon-line", "holo", ["#ffb65c", "#1a1450"], "sun-moon");
  C("galar-heroes", "gold", ["#5a8cff", "#3a0c2a"], "sword-shield");
  C("treasures-of-ruin", "silver", ["#8a6c4a", "#241606"], "tablets");
  C("paldea-legends", "gold", ["#ff5a6e", "#1a1f5c"], "wheels");
  C("mythicals", "holo", ["#ff9ed2", "#3d0c3a"], "myth-star");
  C("pseudo-legends", "holo", ["#f09a42", "#381a06"], "crown-wing");
  C("tyranitar-line", "silver", ["#6aa86a", "#142a14"], "mountain");
  C("garchomp-line", "silver", ["#5a6cd9", "#0c1440"], "fin");
  C("pika-pals", "silver", ["#ffd84a", "#4d3a00"], "bolt");
  C("kanto-fossils", "silver", ["#c9a36b", "#3a260c"], "shell");
  C("glow-up", "gold", ["#4aa8ff", "#0b2259"], "wave");
  C("big-sleep", "silver", ["#4a8a9a", "#0c2228"], "moon");
  C("aura-bond", "silver", ["#4a7cff", "#0c1440"], "paw");
  C("ralts-line", "silver", ["#5fd67a", "#0c3a1c"], "heart-gem");
  return out;
}

const sparkle = (x, y, r) => `<path fill="#fff" filter="url(#gl)" d="M${x} ${y - r}C${x + r * .14} ${y - r * .14} ${x + r * .14} ${y - r * .14} ${x + r} ${y}C${x + r * .14} ${y + r * .14} ${x + r * .14} ${y + r * .14} ${x} ${y + r}C${x - r * .14} ${y + r * .14} ${x - r * .14} ${y + r * .14} ${x - r} ${y}C${x - r * .14} ${y - r * .14} ${x - r * .14} ${y - r * .14} ${x} ${y - r}Z"/>`;

// Laurel branches behind gold and holo milestone medals (not collections, which get ribbons): two curved stems
// rising from the bottom, leaves alternating inside and outside the stem, mirrored for the right side.
function laurel() {
  const R = 70, leaves = [];
  for (let i = 0; i < 6; i++) {
    const deg = 104 + i * 19, out = i % 2 ? 1 : -1, [x, y] = pt(R + out * 3.2, deg);
    const rot = deg + 90 - out * 32; // along the stem, tipped away from it
    leaves.push(`<path d="M0 0C4 -4.2 11 -4.6 15 0C11 4.6 4 4.2 0 0Z" transform="translate(${f2(x)} ${f2(y)}) rotate(${f2(rot)})"/>`);
  }
  const [x0, y0] = pt(R, 98), [x1, y1] = pt(R, 210);
  const branch = `<path fill="none" stroke="url(#mg)" stroke-width="2.6" stroke-linecap="round" d="M${f2(x0)} ${f2(y0)}A${R} ${R} 0 0 1 ${f2(x1)} ${f2(y1)}"/>${leaves.join("")}`;
  return `<g fill="url(#mg)" stroke="${"url(#md)"}" stroke-width=".7" filter="url(#bv)"><g>${branch}</g><g transform="translate(160 0) scale(-1 1)">${branch}</g></g>`;
}

function ribbon(face, m) {
  const tail = `<path fill="url(#rb)" stroke="${m[2]}" stroke-width="1" d="M60 112L80 120L62 158L53 147L41 152Z"/><path fill="none" stroke="url(#mg)" stroke-width="3.2" d="M70 116L52 154"/><path fill="#000" opacity=".22" d="M60 112L80 120L77 127L58 118Z"/>`;
  return `<defs><linearGradient id="rb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${face[1]}"/><stop offset=".45" stop-color="${face[0]}"/><stop offset="1" stop-color="${face[1]}"/></linearGradient></defs>` +
    `<g>${tail}</g><g transform="translate(160 0) scale(-1 1)">${tail}</g>`;
}

function plaque(text, m) {
  const w = Math.max(34, text.length * 10.4 + 16), x = C - w / 2, y = 105, h = 21;
  return `<g filter="url(#bv)"><rect x="${f2(x)}" y="${y}" width="${f2(w)}" height="${h}" rx="5" fill="url(#mg)" stroke="${m[2]}" stroke-width="1.2"/></g>` +
    `<rect x="${f2(x + 2)}" y="${y + 2}" width="${f2(w - 4)}" height="${h - 4}" rx="3.5" fill="none" stroke="${m[0]}" stroke-opacity=".6" stroke-width=".8"/>` +
    `<text x="${C}" y="${y + 15.6}" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="14.5" letter-spacing=".4" fill="${m[2]}">${text}</text>`;
}

function svg([id, group, metal, face, iconKey, label]) {
  const [rim, lip, inner, studs] = SHAPES[group];
  const m = METAL[metal];
  const raw = ICONS[iconKey || id.replace(/^collection-/, "")];
  if (!raw) throw new Error("no icon for " + id);
  const icon = raw.replace(/fill="#fff"/g, 'fill="url(#ig)"').replace(/stroke="#fff"/g, 'stroke="url(#ig)"');
  const holo = metal === "holo";
  const rimStops = holo
    ? HOLO_RIM.map((c, i) => `<stop offset="${f2(i / (HOLO_RIM.length - 1))}" stop-color="${c}"/>`).join("")
    : `<stop offset="0" stop-color="${m[0]}"/><stop offset=".22" stop-color="${m[1]}"/><stop offset=".46" stop-color="${m[2]}"/><stop offset=".6" stop-color="${m[3]}"/><stop offset=".78" stop-color="${m[1]}"/><stop offset="1" stop-color="${m[2]}"/>`;
  const iconStops = holo
    ? `<stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#d9fbff"/><stop offset=".7" stop-color="#f3d9ff"/><stop offset="1" stop-color="#a9b8ff"/>`
    : `<stop offset="0" stop-color="${m[0]}"/><stop offset=".45" stop-color="${m[3]}"/><stop offset=".8" stop-color="${m[1]}"/><stop offset="1" stop-color="${m[1]}"/>`;
  const sunburst = group === "Collections" || group === "Packs";
  const pattern = sunburst
    ? Array.from({ length: 18 }, (_, i) => { const a = i * 20; return `<path d="M${C} ${C}L${pt(90, a).map(f2).join(" ")}L${pt(90, a + 10).map(f2).join(" ")}Z"/>`; }).join("")
    : Array.from({ length: 12 }, (_, i) => `<ellipse cx="${C}" cy="${C}" rx="40" ry="15" transform="rotate(${i * 15} ${C} ${C})"/>`).join("") + `<circle cx="${C}" cy="${C}" r="44"/><circle cx="${C}" cy="${C}" r="30"/>`;
  const studRing = studs
    ? Array.from({ length: 32 }, (_, i) => { const [x, y] = pt(group === "Daily" ? 59.5 : 56.5, i * 11.25); return `<circle cx="${f2(x)}" cy="${f2(y)}" r="1.15"/>`; }).join("") : "";
  const gold = metal === "gold" || holo;
  const s = ICON_SCALE[group];
  const sparkles = gold ? (holo ? sparkle(124, 36, 7) + sparkle(36, 118, 5) + sparkle(130, 104, 4) : sparkle(122, 38, 6.5) + sparkle(38, 116, 4.5)) : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
<defs>
<linearGradient id="mg" gradientUnits="userSpaceOnUse" x1="22" y1="14" x2="138" y2="150">${rimStops}</linearGradient>
<linearGradient id="ml" gradientUnits="userSpaceOnUse" x1="138" y1="150" x2="22" y2="14">${rimStops}</linearGradient>
<linearGradient id="md" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="160"><stop offset="0" stop-color="${m[1]}"/><stop offset="1" stop-color="${m[2]}"/></linearGradient>
<linearGradient id="ig" gradientUnits="userSpaceOnUse" x1="60" y1="40" x2="100" y2="124">${iconStops}</linearGradient>
<radialGradient id="ef" gradientUnits="userSpaceOnUse" cx="66" cy="56" r="74"><stop offset="0" stop-color="${face[0]}"/><stop offset=".62" stop-color="${face[1]}"/><stop offset="1" stop-color="#05070f"/></radialGradient>
<linearGradient id="gs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="sh" gradientUnits="userSpaceOnUse" x1="20" y1="20" x2="140" y2="140"><stop offset=".32" stop-color="#fff" stop-opacity="0"/><stop offset=".42" stop-color="#fff" stop-opacity=".28"/><stop offset=".47" stop-color="#fff" stop-opacity=".06"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
${holo ? `<linearGradient id="hf" gradientUnits="userSpaceOnUse" x1="30" y1="40" x2="130" y2="120"><stop offset="0" stop-color="#7ff6ff"/><stop offset=".3" stop-color="#c9a6ff"/><stop offset=".55" stop-color="#ffb3e8"/><stop offset=".8" stop-color="#fff1a6"/><stop offset="1" stop-color="#7ff6ff"/></linearGradient>` : ""}
<clipPath id="cf"><path d="${inner}"/></clipPath>
<clipPath id="co"><path d="${rim}"/></clipPath>
<filter id="ds" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur in="SourceAlpha" stdDeviation="3.2"/><feOffset dy="4" result="b"/><feFlood flood-color="#000" flood-opacity=".55"/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="bv" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="1.8" result="b"/><feSpecularLighting in="b" surfaceScale="3.5" specularConstant="1" specularExponent="20" lighting-color="#fff" result="sp"><feDistantLight azimuth="225" elevation="42"/></feSpecularLighting><feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/><feComposite in="SourceGraphic" in2="spi" operator="arithmetic" k2="1" k3=".7"/></filter>
<filter id="em" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feOffset in="SourceAlpha" dy="2.4" result="o"/><feGaussianBlur in="o" stdDeviation="1.5" result="ob"/><feFlood flood-color="#000" flood-opacity=".7"/><feComposite in2="ob" operator="in" result="shd"/><feGaussianBlur in="SourceAlpha" stdDeviation="1.1" result="b"/><feSpecularLighting in="b" surfaceScale="2.6" specularConstant="1.05" specularExponent="24" lighting-color="#fff" result="sp"><feDistantLight azimuth="225" elevation="46"/></feSpecularLighting><feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/><feComposite in="SourceGraphic" in2="spi" operator="arithmetic" k2="1" k3=".8" result="lit"/><feMerge><feMergeNode in="shd"/><feMergeNode in="lit"/></feMerge></filter>
<filter id="is" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.4"/></filter>
<filter id="gl" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur in="SourceGraphic" stdDeviation="1.6" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<g filter="url(#ds)">
${group === "Collections" ? ribbon(face, m) : gold ? laurel() : ""}
<path d="${rim}" fill="url(#mg)" stroke="${m[2]}" stroke-width="1.2" filter="url(#bv)"/>
<path d="${lip}" fill="url(#ml)" stroke="${m[2]}" stroke-opacity=".7" stroke-width="1"/>
<path d="${inner}" fill="url(#ef)"/>
<g clip-path="url(#cf)">
<g fill="#fff" fill-opacity=".055" stroke="#fff" stroke-opacity="${sunburst ? 0 : .09}" stroke-width=".7">${sunburst ? pattern : pattern.replace(/<(ellipse|circle)/g, '<$1 fill="none"')}</g>
${holo ? `<path d="${inner}" fill="url(#hf)" opacity=".26"/>` : ""}
<path d="${inner}" fill="none" stroke="#000" stroke-opacity=".75" stroke-width="9" filter="url(#is)"/>
</g>
<path d="${inner}" fill="none" stroke="${m[0]}" stroke-opacity=".55" stroke-width=".8"/>
${studRing ? `<g fill="${m[0]}" opacity=".9">${studRing}</g>` : ""}
<g filter="url(#em)"><g transform="translate(${C} ${C + (label ? -9 : group === "Packs" ? 2 : 0)}) scale(${label ? s * 0.78 : s}) translate(-60 -60)">${icon}</g></g>
<g clip-path="url(#cf)"><ellipse cx="${C}" cy="${C - 30}" rx="50" ry="30" fill="url(#gs)"/></g>
<g clip-path="url(#co)"><rect width="160" height="160" fill="url(#sh)"/></g>
${label ? plaque(label, holo ? METAL.silver : m) : ""}
</g>
${sparkles}
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
const hash = crypto.createHash("sha256");
for (const b of BADGES) { const body = svg(b); hash.update(body); fs.writeFileSync(path.join(OUT, b[0] + ".svg"), body); }
// Dec 4 2026 (Trevor): ChatGPT-made badge art. public/site/img/badges/<id>.webp wins over the drawn SVG when present
// (made by scripts/site/badge-webp.py from the approved 2x2 sheets; the SVG stays as the fallback source).
const EXT = Object.fromEntries(BADGES.map((b) => [b[0], fs.existsSync(path.join(OUT, b[0] + ".webp")) ? "webp" : "svg"]));
for (const b of BADGES) if (EXT[b[0]] === "webp") hash.update(fs.readFileSync(path.join(OUT, b[0] + ".webp")));
// Cache-busting version for the badge URLs (app/site/engage/badge-art.ts).
fs.writeFileSync(path.resolve("app/site/engage/badge-art.ts"),
  `// Generated by scripts/site/make-badges.mjs. Collectible badge art: public/site/img/badges/<mission id>.webp (or .svg)\n` +
  `export const BADGE_ART_V = "${hash.digest("hex").slice(0, 10)}";\n` +
  `export const BADGE_IDS: readonly string[] = ${JSON.stringify(BADGES.map((b) => b[0]))};\n` +
  `const WEBP = new Set<string>(${JSON.stringify(BADGES.filter((b) => EXT[b[0]] === "webp").map((b) => b[0]))});\n` +
  `export const badgeArt = (id: string) => (BADGE_IDS.includes(id) ? \`/site/img/badges/\${id}.\${WEBP.has(id) ? "webp" : "svg"}?v=\${BADGE_ART_V}\` : null);\n`);
console.log("wrote", BADGES.length, "badges to", OUT);

// Collector Milestones medallions (Dec 6 2026): public/site/img/rewards/milestones/<reward>-<metal>[-<label key>].svg.
// Not badges (no mission), so they stay out of BADGE_IDS. Metal follows the step: bronze under $100, silver to $250,
// gold to $500, holo from $500. app/site/promos/milestones.server.ts names the file (medal) for each step.
const MS_OUT = path.resolve("public/site/img/rewards/milestones");
fs.mkdirSync(MS_OUT, { recursive: true });
const MS_FACE = { bits: ["#ffb65c", "#5a2a06"], boost: ["#2ee6f0", "#06424a"], ship: ["#4d63ff", "#121a5c"], ring: ["#b98cff", "#2a0f5c"] };
const MS_KIND = { bits: ["Vault", "coins", "+100"], boost: ["Daily", "boost", "+10%"], ship: ["Packs", "ship", "FREE"], ring: ["Pokédex", "ring-medal", ""], "ring-bits": ["Pokédex", "ring-medal", "+100"] };
let msCount = 0;
for (const metal of ["bronze", "silver", "gold", "holo"]) for (const [kind, [group, icon, label]] of Object.entries(MS_KIND)) {
  fs.writeFileSync(path.join(MS_OUT, `${kind}-${metal}.svg`), svg([`ms-${kind}`, group, metal, MS_FACE[kind.split("-")[0]], icon, label]));
  msCount++;
}
console.log("wrote", msCount, "milestone medals to", MS_OUT);
