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
};

// [id, group, metal, enamel colors (light, deep)]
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
];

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

function svg([id, group, metal, face]) {
  const [rim, lip, inner, studs] = SHAPES[group];
  const m = METAL[metal];
  const raw = ICONS[id.replace(/^collection-/, "")];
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
<g filter="url(#em)"><g transform="translate(${C} ${C + (group === "Packs" ? 2 : 0)}) scale(${s}) translate(-60 -60)">${icon}</g></g>
<g clip-path="url(#cf)"><ellipse cx="${C}" cy="${C - 30}" rx="50" ry="30" fill="url(#gs)"/></g>
<g clip-path="url(#co)"><rect width="160" height="160" fill="url(#sh)"/></g>
</g>
${sparkles}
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
