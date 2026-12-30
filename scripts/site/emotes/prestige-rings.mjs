// Collector Rings (Collector Milestones) and Won Rings (Leaderboard + Pull of the Week), Dec 6 2026 redesign.
// Trevor: "The frames are not great, they need to look better ... bring all of these to the quality level of the
// current website if not even better". Same box and hole as the Pack Pass frames (make-frames.mjs): 256x256, icon
// circle at (128,120) radius 86, name plate at y 206. Built from layered parts: beveled metal band with engraving,
// laurels, wings or crystal shards, a crest on top (shield, cut gem, trophy, medal, chevrons, card) and a name plate.
// Higher tiers move (shine sweep, halo, twinkles; still under prefers-reduced-motion).
// The -sm versions (under 48px: chat, header, leaderboard rows) keep the bold band, crest gem and color only.
import { readFileSync } from "node:fs";

const FONT = JSON.parse(readFileSync("scripts/site/emotes/art/outfit-800-glyphs.json", "utf8"));
const cx = 128, cy = 120, r = 86;
const NAVY = "#0E1630";
const RM = "@media (prefers-reduced-motion:reduce){*{animation:none!important}}";
const f = (n) => Number(n.toFixed(2));
const at = (deg, rr) => [cx + rr * Math.cos((deg * Math.PI) / 180), cy + rr * Math.sin((deg * Math.PI) / 180)];
const stops = (list) => list.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ""}/>`).join("");
const lin = (id, list, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops(list)}</linearGradient>`;
const glow = (id, sd) => `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${sd}"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const shadow = (id) => `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="1.6" flood-color="#000" flood-opacity=".55"/></filter>`;
const circle = (rr, stroke, w, extra = "") => `<circle cx="${cx}" cy="${cy}" r="${f(rr)}" fill="none" stroke="${stroke}" stroke-width="${w}"${extra ? " " + extra : ""}/>`;

function text(str, x, y, size, attrs, track = 0) {
  const s = size / FONT.upm;
  const adv = (ch) => (ch === " " ? 0.26 * FONT.upm : FONT.glyphs[ch].adv);
  const widths = [...str].map((ch) => adv(ch) * s + track);
  const total = widths.reduce((a, b) => a + b, 0) - track;
  let pen = x - total / 2;
  return [...str].map((ch, i) => {
    const g = ch === " " ? "" : `<path transform="translate(${f(pen)},${y}) scale(${s.toFixed(4)})" d="${FONT.glyphs[ch].d}" ${attrs}/>`;
    pen += widths[i];
    return g;
  }).join("");
}
const star4 = (x, y, rr, fill, cls = "") => `<polygon${cls ? ` class="${cls}"` : ""} points="${f(x)},${f(y - rr)} ${f(x + rr * 0.24)},${f(y - rr * 0.24)} ${f(x + rr)},${f(y)} ${f(x + rr * 0.24)},${f(y + rr * 0.24)} ${f(x)},${f(y + rr)} ${f(x - rr * 0.24)},${f(y + rr * 0.24)} ${f(x - rr)},${f(y)} ${f(x - rr * 0.24)},${f(y - rr * 0.24)}" fill="${fill}"/>`;
const star5 = (x, y, ro, ri, fill, extra = "") => {
  const pts = Array.from({ length: 10 }, (_, i) => { const a = -90 + i * 36, rr = i % 2 ? ri : ro; return `${f(x + rr * Math.cos((a * Math.PI) / 180))},${f(y + rr * Math.sin((a * Math.PI) / 180))}`; });
  return `<polygon points="${pts.join(" ")}" fill="${fill}"${extra ? " " + extra : ""}/>`;
};

/* ---------- parts ---------- */
const BAND_IN = r + 1.5, BAND_W = 13, MID = BAND_IN + BAND_W / 2, BAND_OUT = BAND_IN + BAND_W;

// Beveled band: dark rims, metal gradient (lit from the top), a bright inner bevel line and a dark lower bevel.
function band(p, m) {
  return circle(BAND_OUT + 1.4, NAVY, 3) + circle(MID, `url(#${p}-band)`, BAND_W) +
    circle(BAND_OUT - 1.6, `url(#${p}-hi)`, 1.6, 'opacity=".9"') + circle(BAND_IN + 1.4, `url(#${p}-lo)`, 1.6, 'opacity=".8"') +
    circle(BAND_IN - 0.4, NAVY, 2.6) + (m.inlay ? circle(MID, m.inlay, 2.2, 'opacity=".95"') + circle(MID, "#FFFFFF", 0.7, 'opacity=".35"') : "");
}
function bandDefs(p, m) {
  return lin(`${p}-band`, m.band, 0.25, 1) + lin(`${p}-hi`, [[0, "#FFFFFF", 0.95], [0.45, "#FFFFFF", 0.15], [1, "#FFFFFF", 0]]) +
    lin(`${p}-lo`, [[0, "#000", 0], [0.6, "#000", 0.25], [1, "#000", 0.7]]);
}
// Engraving: fine radial cuts around the band.
function engrave(n, color = "#000", op = 0.28) {
  return Array.from({ length: n }, (_, i) => {
    const d = (360 / n) * i;
    const [x1, y1] = at(d, BAND_IN + 3), [x2, y2] = at(d, BAND_OUT - 3);
    return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${color}" stroke-width="1" opacity="${op}"/>`;
  }).join("");
}
// Round rivets with a highlight.
function rivets(degs, fill) {
  return degs.map((d) => { const [x, y] = at(d, MID); return `<circle cx="${f(x)}" cy="${f(y)}" r="3.6" fill="${fill}" stroke="${NAVY}" stroke-width="1.3"/><circle cx="${f(x - 1)}" cy="${f(y - 1.2)}" r="1.2" fill="#FFFFFF" opacity=".85"/>`; }).join("");
}
// Laurel branch on both sides: a stem arc outside the band with paired leaves, from the bottom up to `top` degrees
// above the horizontal. Drawn behind the band so the inner leaves tuck under it.
function laurel(p, count, top = 38, R = BAND_OUT + 8) {
  const leaf = (x, y, ang, len, wid) => `<g transform="translate(${f(x)},${f(y)}) rotate(${f(ang)})"><path d="M0,0 C${f(len * 0.3)},${f(-wid)} ${f(len * 0.75)},${f(-wid)} ${len},0 C${f(len * 0.75)},${f(wid * 0.8)} ${f(len * 0.3)},${f(wid * 0.8)} 0,0Z" fill="url(#${p}-leaf)" stroke="${NAVY}" stroke-width="1.2"/>` +
    `<path d="M1.5,0 Q${f(len * 0.5)},${f(-wid * 0.25)} ${f(len - 2)},0" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".9"/><path d="M${f(len * 0.2)},${f(-wid * 0.45)} Q${f(len * 0.5)},${f(-wid * 0.85)} ${f(len * 0.8)},${f(-wid * 0.4)}" fill="none" stroke="#FFFFFF" stroke-opacity=".55" stroke-width="1"/></g>`;
  const start = 104, end = 180 + top;
  const side = (right) => {
    const P = (a) => at(right ? 180 - a : a, R);
    const [sx, sy] = P(start), [ex, ey] = P(end);
    let out = `<path d="M${f(sx)},${f(sy)} A${R},${R} 0 0,${right ? 0 : 1} ${f(ex)},${f(ey)}" fill="none" stroke="url(#${p}-leaf)" stroke-width="2.4" stroke-linecap="round"/>`;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const a = start + (end - start) * t;
      const [x, y] = P(a);
      const dir = right ? 90 - a : a + 90;
      const len = 20 - t * 7, wid = 7 - t * 2.4;
      out += leaf(x, y, right ? dir + 40 : dir - 40, len, wid);
      out += leaf(x, y, right ? dir - 34 : dir + 34, len * 0.82, wid * 0.85);
    }
    const tip = leaf(ex, ey, right ? 90 - end : end + 90, 14, 5);
    return out + tip;
  };
  return `<g filter="url(#${p}-sh)">${side(false)}${side(true)}</g>`;
}
// Feathered wings at the sides (cobalt).
function wings(p) {
  const wing = (right) => {
    let out = "";
    for (let i = 5; i >= 0; i--) {
      const a = 192 - i * 14, len = 30 - i * 3, wd = 7 - i * 0.6;
      const deg = right ? 180 - a : a;
      const [x, y] = at(deg, BAND_OUT - 4);
      const rot = right ? deg - 18 : deg + 18;
      out += `<path d="M0,${-wd} C${f(len * 0.5)},${f(-wd * 1.25)} ${f(len * 0.88)},${f(-wd * 0.7)} ${len},0 C${f(len * 0.8)},${f(wd * 0.55)} ${f(len * 0.45)},${f(wd * 0.9)} 0,${wd}Z" transform="translate(${f(x)},${f(y)}) rotate(${f(rot)})" fill="url(#${p}-wing)" stroke="${NAVY}" stroke-width="1.3"/>` +
        `<path d="M2,0 L${f(len - 6)},0" transform="translate(${f(x)},${f(y)}) rotate(${f(rot)})" stroke="#FFFFFF" stroke-opacity=".55" stroke-width="1.1"/>`;
    }
    return out;
  };
  return `<g filter="url(#${p}-sh)">${wing(false)}${wing(true)}</g>`;
}
// Crystal shards pointing out from the band (prism).
function shards(p, degs) {
  return degs.map((d, i) => {
    const len = i % 2 ? 19 : 28;
    const [x, y] = at(d, BAND_OUT + 1);
    return `<polygon points="0,-5.5 ${len},0 0,5.5 -3,0" transform="translate(${f(x)},${f(y)}) rotate(${f(d)})" fill="url(#${p}-gem)" stroke="${NAVY}" stroke-width="1.1"/>` +
      `<polygon points="0,-5.5 ${len},0 0,0" transform="translate(${f(x)},${f(y)}) rotate(${f(d)})" fill="#FFFFFF" opacity=".45"/>`;
  }).join("");
}
// Cut gem: kite with four facets and a glint.
function gem(p, x, y, s, mount) {
  const T = [x, y - s], R = [x + s * 0.82, y - s * 0.12], B = [x, y + s], L = [x - s * 0.82, y - s * 0.12], C = [x, y - s * 0.12];
  const tri = (a, b, c, fill, op = 1) => `<polygon points="${f(a[0])},${f(a[1])} ${f(b[0])},${f(b[1])} ${f(c[0])},${f(c[1])}" fill="${fill}" opacity="${op}"/>`;
  return (mount ? `<polygon points="${f(T[0])},${f(T[1] - 4)} ${f(R[0] + 4)},${f(R[1])} ${f(B[0])},${f(B[1] + 4)} ${f(L[0] - 4)},${f(L[1])}" fill="url(#${p}-mount)" stroke="${NAVY}" stroke-width="1.6"/>` : "") +
    `<g filter="url(#${p}-sh)">${tri(T, R, C, `url(#${p}-gem)`)}${tri(T, L, C, `url(#${p}-gem)`)}${tri(L, B, C, `url(#${p}-gem)`)}${tri(R, B, C, `url(#${p}-gem)`)}` +
    tri(T, L, C, "#FFFFFF", 0.42) + tri(R, B, C, "#000", 0.28) + tri(L, B, C, "#000", 0.12) +
    `<polygon points="${f(T[0])},${f(T[1])} ${f(R[0])},${f(R[1])} ${f(B[0])},${f(B[1])} ${f(L[0])},${f(L[1])}" fill="none" stroke="${NAVY}" stroke-width="1.5"/></g>` +
    star4(x - s * 0.3, y - s * 0.42, s * 0.34, "#FFFFFF", "gl");
}
// Shield crest with stars (bronze).
function shield(p, x, y, stars) {
  return `<g filter="url(#${p}-sh)"><path d="M${x - 13},${y - 12} H${x + 13} V${y + 1} C${x + 13},${y + 9} ${x + 6},${y + 14} ${x},${y + 17} C${x - 6},${y + 14} ${x - 13},${y + 9} ${x - 13},${y + 1}Z" fill="url(#${p}-band)" stroke="${NAVY}" stroke-width="2"/>` +
    `<path d="M${x - 9},${y - 8.5} H${x + 9} V${y + 1} C${x + 9},${y + 6.5} ${x + 4},${y + 10.5} ${x},${y + 12.5} C${x - 4},${y + 10.5} ${x - 9},${y + 6.5} ${x - 9},${y + 1}Z" fill="${NAVY}" opacity=".55"/>` +
    Array.from({ length: stars }, (_, i) => star5(x + (i - (stars - 1) / 2) * 8, y + 1, 4.4, 1.9, `url(#${p}-hi2)`)).join("") + "</g>";
}
// Trophy crest (champion).
function trophy(p, x, y) {
  return `<g filter="url(#${p}-sh)"><path d="M${x - 9},${y - 9} C${x - 19},${y - 9} ${x - 19},${y + 4} ${x - 7},${y + 4}" fill="none" stroke="url(#${p}-band)" stroke-width="3.4"/><path d="M${x + 9},${y - 9} C${x + 19},${y - 9} ${x + 19},${y + 4} ${x + 7},${y + 4}" fill="none" stroke="url(#${p}-band)" stroke-width="3.4"/>` +
    `<path d="M${x - 12},${y - 13} H${x + 12} V${y - 6} C${x + 12},${y + 4} ${x + 5},${y + 8} ${x},${y + 8} C${x - 5},${y + 8} ${x - 12},${y + 4} ${x - 12},${y - 6}Z" fill="url(#${p}-band)" stroke="${NAVY}" stroke-width="1.8"/>` +
    `<rect x="${x - 3}" y="${y + 7}" width="6" height="6" fill="url(#${p}-band)" stroke="${NAVY}" stroke-width="1.4"/><rect x="${x - 10}" y="${y + 12}" width="20" height="6" rx="2" fill="url(#${p}-band)" stroke="${NAVY}" stroke-width="1.6"/>` +
    `<path d="M${x - 8},${y - 10} V${y - 5} C${x - 8},${y} ${x - 5},${y + 3} ${x - 2},${y + 4}" fill="none" stroke="#FFFFFF" stroke-width="1.6" opacity=".7"/>` +
    star5(x, y - 3.5, 5, 2.1, "#FFFFFF", 'opacity=".95"') + "</g>";
}
// Medal crest (podium): ribbon tails and a disc with a star.
function medal(p, x, y) {
  return `<g filter="url(#${p}-sh)"><path d="M${x - 9},${y - 16} L${x - 3},${y - 2} L${x - 11},${y - 2}Z" fill="#2EE6F0" stroke="${NAVY}" stroke-width="1.3"/><path d="M${x + 9},${y - 16} L${x + 3},${y - 2} L${x + 11},${y - 2}Z" fill="#4057F5" stroke="${NAVY}" stroke-width="1.3"/>` +
    `<circle cx="${x}" cy="${y + 4}" r="11.5" fill="url(#${p}-band)" stroke="${NAVY}" stroke-width="2"/><circle cx="${x}" cy="${y + 4}" r="8" fill="none" stroke="#FFFFFF" stroke-opacity=".6" stroke-width="1.2"/>` +
    star5(x, y + 4.5, 5.4, 2.3, "#FFFFFF") + "</g>";
}
// Rank chevrons (top 10).
function chevrons(p, x, y) {
  return `<g filter="url(#${p}-sh)">` + [0, 1, 2].map((i) => `<path d="M${x - 13},${y - 8 + i * 7} L${x},${y - 15 + i * 7} L${x + 13},${y - 8 + i * 7} L${x + 13},${y - 3 + i * 7} L${x},${y - 10 + i * 7} L${x - 13},${y - 3 + i * 7}Z" fill="url(#${p}-band)" stroke="${NAVY}" stroke-width="1.5"/>`).join("") + "</g>";
}
// Card crest (pull of the week): a tilted card with a star, flash rays behind.
function cardCrest(p, x, y) {
  const rays = Array.from({ length: 12 }, (_, i) => { const a = i * 30; const [x1, y1] = [x + 15 * Math.cos((a * Math.PI) / 180), y + 15 * Math.sin((a * Math.PI) / 180)], [x2, y2] = [x + (i % 2 ? 22 : 28) * Math.cos((a * Math.PI) / 180), y + (i % 2 ? 22 : 28) * Math.sin((a * Math.PI) / 180)]; return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#FFE07A" stroke-width="${i % 2 ? 1.6 : 2.4}" stroke-linecap="round"/>`; }).join("");
  return `<g class="flash">${rays}</g><g filter="url(#${p}-sh)" transform="rotate(-8 ${x} ${y})"><rect x="${x - 10}" y="${y - 14}" width="20" height="28" rx="3.4" fill="url(#${p}-card)" stroke="${NAVY}" stroke-width="1.8"/>` +
    `<rect x="${x - 7}" y="${y - 11}" width="14" height="22" rx="2" fill="none" stroke="#FFFFFF" stroke-opacity=".7" stroke-width="1"/>` + star5(x, y, 6, 2.6, "#FFFFFF") + "</g>";
}
// Name plate at the bottom, like the Pack Pass frames.
function plate(p, label, w) {
  const y = 207, h = 28;
  return `<g filter="url(#${p}-sh)"><rect x="${f(cx - w / 2)}" y="${y}" width="${w}" height="${h}" rx="14" fill="url(#${p}-plate)" stroke="url(#${p}-band)" stroke-width="3"/>` +
    `<rect x="${f(cx - w / 2 + 4)}" y="${y + 3}" width="${w - 8}" height="${h / 2 - 3}" rx="9" fill="#FFFFFF" opacity=".08"/></g>` +
    text(label, cx, y + 19.8, 15, `fill="url(#${p}-ptext)"`, 1.1);
}
// Moving shine: a skewed light bar clipped to the band.
function shineDefs(p) {
  return `<clipPath id="${p}-clip"><path clip-rule="evenodd" fill-rule="evenodd" d="M${cx - BAND_OUT},${cy} a${BAND_OUT},${BAND_OUT} 0 1,0 ${BAND_OUT * 2},0 a${BAND_OUT},${BAND_OUT} 0 1,0 ${-BAND_OUT * 2},0Z M${cx - BAND_IN},${cy} a${BAND_IN},${BAND_IN} 0 1,0 ${BAND_IN * 2},0 a${BAND_IN},${BAND_IN} 0 1,0 ${-BAND_IN * 2},0Z"/></clipPath>` +
    lin(`${p}-sw`, [[0, "#FFFFFF", 0], [0.5, "#FFFFFF", 0.9], [1, "#FFFFFF", 0]], 1, 0);
}
const shine = (p) => `<g clip-path="url(#${p}-clip)"><rect class="sweep" x="0" y="0" width="44" height="256" fill="url(#${p}-sw)" transform="skewX(-20)"/></g>`;
const twinkles = (pts) => pts.map(([d, rr, s, k]) => { const [x, y] = at(d, rr); return star4(x, y, s, "#FFFFFF", `tw t${k}`); }).join("");
const STYLE = (o) => [
  o.sweep ? `.sweep{animation:sweep ${o.sweep}s ease-in-out infinite}@keyframes sweep{0%{transform:skewX(-20deg) translateX(-120px)}55%,100%{transform:skewX(-20deg) translateX(330px)}}` : "",
  o.halo ? `.halo{animation:halo 2.6s ease-in-out infinite}@keyframes halo{0%,100%{opacity:.25}50%{opacity:.7}}` : "",
  o.tw ? `.tw{animation:tw 2.4s ease-in-out infinite;transform-box:fill-box;transform-origin:center}.t2{animation-delay:-.8s}.t3{animation-delay:-1.6s}@keyframes tw{0%,100%{transform:scale(0) rotate(0);opacity:0}45%{transform:scale(1) rotate(45deg);opacity:1}75%{transform:scale(0) rotate(90deg);opacity:0}}` : "",
  o.gl ? `.gl{animation:gl 3s ease-in-out infinite;transform-box:fill-box;transform-origin:center}@keyframes gl{0%,70%,100%{transform:scale(.3);opacity:.2}80%{transform:scale(1.1);opacity:1}}` : "",
  o.spin ? `.holo{animation:spin ${o.spin}s linear infinite;transform-origin:${cx}px ${cy}px}@keyframes spin{to{transform:rotate(360deg)}}` : "",
  o.flash ? `.flash{animation:flash 1.8s ease-in-out infinite;transform-box:fill-box;transform-origin:center}@keyframes flash{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1.08)}}` : "",
].join("");

/* ---------- palettes ---------- */
const PAL = {
  bronze: { band: [[0, "#FFD3A6"], [0.35, "#D98C4E"], [0.7, "#9A5426"], [1, "#5E2E10"]], leaf: [[0, "#F2B27A"], [1, "#8A4A1E"]], plate: [[0, "#3A2010"], [1, "#1E1008"]], ptext: [[0, "#FFE2C2"], [1, "#F2B27A"]], halo: "#E08A4A", gem: [[0, "#FFD3A6"], [1, "#9A5426"]], mount: [[0, "#F2B27A"], [1, "#6E3A16"]] },
  silver: { band: [[0, "#FFFFFF"], [0.35, "#D7DEE8"], [0.7, "#8C98AB"], [1, "#4F5A6B"]], leaf: [[0, "#FFFFFF"], [1, "#8C98AB"]], plate: [[0, "#2A3240"], [1, "#151A23"]], ptext: [[0, "#FFFFFF"], [1, "#C8D1DE"]], halo: "#BFD0EA", gem: [[0, "#9FD0FF"], [0.5, "#3D7BFF"], [1, "#1A2FA8"]], mount: [[0, "#FFFFFF"], [1, "#7D889A"]] },
  gold: { band: [[0, "#FFF6C9"], [0.3, "#FFD24D"], [0.7, "#D9951C"], [1, "#8A560C"]], leaf: [[0, "#FFF1B8"], [1, "#C47F12"]], plate: [[0, "#3B2A08"], [1, "#1E1504"]], ptext: [[0, "#FFF6C9"], [1, "#FFC94D"]], halo: "#FFC94D", gem: [[0, "#FF9FB0"], [0.5, "#F0284A"], [1, "#8A0F25"]], mount: [[0, "#FFF1B8"], [1, "#B5791A"]] },
  cobalt: { band: [[0, "#A9B7FF"], [0.35, "#5B70FF"], [0.7, "#2B3FD1"], [1, "#141F7A"]], inlay: "#FFC94D", leaf: [[0, "#FFF1B8"], [1, "#C47F12"]], wing: [[0, "#E9EEFF"], [0.5, "#8FA0FF"], [1, "#3446D8"]], plate: [[0, "#18205A"], [1, "#0B1033"]], ptext: [[0, "#FFF1B8"], [1, "#FFC94D"]], halo: "#4F66FF", gem: [[0, "#E8FFFF"], [0.5, "#2EE6F0"], [1, "#0F8FA8"]], mount: [[0, "#FFF1B8"], [1, "#B5791A"]] },
  prism: { band: [[0, "#7DF3EA"], [0.25, "#9FB4FF"], [0.5, "#C79BFF"], [0.75, "#FF8BD8"], [1, "#FFE38A"]], inlay: "#FFFFFF", plate: [[0, "#2A1450"], [1, "#120A28"]], ptext: [[0, "#E8FFFE"], [0.5, "#FFC6EE"], [1, "#FFE9A6"]], halo: "#C79BFF", gem: [[0, "#FFFFFF"], [0.35, "#BFF7F4"], [0.7, "#E4C4FF"], [1, "#FFB3E6"]], mount: [[0, "#FFFFFF"], [1, "#B98CFF"]] },
  champion: { band: [[0, "#FFF8D6"], [0.25, "#FFD84D"], [0.6, "#FFA62E"], [1, "#A85A10"]], leaf: [[0, "#FFF6C9"], [1, "#D9951C"]], plate: [[0, "#4A2A06"], [1, "#241403"]], ptext: [[0, "#FFF8D6"], [1, "#FFC94D"]], halo: "#FFB627", gem: [[0, "#FFF6C9"], [1, "#D9951C"]], mount: [[0, "#FFF1B8"], [1, "#B5791A"]] },
  podium: { band: [[0, "#FFFFFF"], [0.35, "#CDEFF5"], [0.7, "#7FB3C4"], [1, "#3E6577"]], leaf: [[0, "#F2FDFF"], [1, "#7FB3C4"]], plate: [[0, "#13303A"], [1, "#0A1A20"]], ptext: [[0, "#FFFFFF"], [1, "#9FE8F0"]], halo: "#9FE8F0", gem: [[0, "#E8FFFF"], [1, "#2EB8C7"]], mount: [[0, "#FFFFFF"], [1, "#7FB3C4"]] },
  top10: { leaf: [[0, "#E8FFFE"], [1, "#1C93A6"]], band: [[0, "#B8FBF5"], [0.35, "#3FD8E3"], [0.7, "#1C93A6"], [1, "#0D4E5C"]], plate: [[0, "#0D3A42"], [1, "#071E23"]], ptext: [[0, "#E8FFFE"], [1, "#7DF3EA"]], halo: "#2EE6F0", gem: [[0, "#E8FFFF"], [1, "#1C93A6"]], mount: [[0, "#B8FBF5"], [1, "#1C93A6"]] },
  potw: { band: [[0, "#FFC2EA"], [0.3, "#FF6FD8"], [0.65, "#9B6BFF"], [1, "#3B2A9C"]], inlay: "#FFE07A", plate: [[0, "#3A1450"], [1, "#1C0A28"]], ptext: [[0, "#FFF3C2"], [1, "#FFC94D"]], halo: "#FF6FD8", card: [[0, "#FFE9A6"], [0.5, "#FF9BD8"], [1, "#9B6BFF"]], gem: [[0, "#FFF3C2"], [1, "#FF6FD8"]], mount: [[0, "#FFF1B8"], [1, "#B5791A"]] },
  // Level Rings (Trevor, Dec 30 2026): Titan steel and copper, Celestial night sky, Immortal storm, Eternal eclipse, Infinite prism.
  titan: { band: [[0, "#FFE3CC"], [0.3, "#E08A52"], [0.65, "#8C94A6"], [1, "#363D4B"]], inlay: "#4DE8FF", plate: [[0, "#33241A"], [1, "#15100D"]], ptext: [[0, "#FFE9D8"], [1, "#FF9D5C"]], halo: "#FF9D5C", gem: [[0, "#E8FFFF"], [0.5, "#4DE8FF"], [1, "#1579A0"]], mount: [[0, "#E6EAF2"], [1, "#5A6375"]] },
  celestial: { band: [[0, "#B9ADFF"], [0.35, "#5A48D6"], [0.7, "#2A2170"], [1, "#120E38"]], inlay: "#FFD98A", wing: [[0, "#FFFFFF"], [0.5, "#B9ADFF"], [1, "#5A48D6"]], plate: [[0, "#231B5E"], [1, "#0D0A28"]], ptext: [[0, "#FFFFFF"], [1, "#FFD98A"]], halo: "#8C7BFF", gem: [[0, "#FFF6DC"], [0.5, "#FFD98A"], [1, "#C98A2B"]], mount: [[0, "#E4DEFF"], [1, "#5A48D6"]] },
  immortal: { band: [[0, "#F0FBFF"], [0.3, "#5CC8FF"], [0.65, "#1E6FC4"], [1, "#0B2A5C"]], inlay: "#FFE45C", plate: [[0, "#0E2F5C"], [1, "#061226"]], ptext: [[0, "#FFFFFF"], [1, "#FFE45C"]], halo: "#5CC8FF", gem: [[0, "#FFFBD6"], [0.5, "#FFE45C"], [1, "#D99A1C"]], mount: [[0, "#DDF4FF"], [1, "#1E6FC4"]] },
  eternal: { band: [[0, "#5A3A78"], [0.4, "#1D0F2C"], [0.75, "#2B1230"], [1, "#0A0510"]], inlay: "#FF7A4D", wing: [[0, "#FFC9A0"], [0.4, "#FF7A4D"], [1, "#5B1E4A"]], plate: [[0, "#2B1230"], [1, "#0A0510"]], ptext: [[0, "#FFE9DA"], [1, "#FF9A6B"]], halo: "#FF7A4D", gem: [[0, "#FFFFFF"], [0.4, "#FFB27A"], [1, "#D1431F"]], mount: [[0, "#C9A4FF"], [1, "#4A2A78"]] },
  infinite: { band: [[0, "#FFFFFF"], [0.2, "#7DF3EA"], [0.45, "#A98BFF"], [0.7, "#FF8BD8"], [1, "#FFE38A"]], inlay: "#FFFFFF", leaf: [[0, "#FFF6C9"], [1, "#E0A12E"]], wing: [[0, "#FFFFFF"], [0.35, "#7DF3EA"], [0.7, "#A98BFF"], [1, "#FF8BD8"]], plate: [[0, "#2B1A66"], [1, "#0C0826"]], ptext: [[0, "#E8FFFE"], [0.5, "#FFC6EE"], [1, "#FFE9A6"]], halo: "#A98BFF", gem: [[0, "#FFFFFF"], [0.35, "#7DF3EA"], [0.7, "#FF8BD8"], [1, "#FFE38A"]], mount: [[0, "#FFF6C9"], [1, "#C98A2B"]] },
};

function defsFor(p, m) {
  return bandDefs(p, m) + shadow(`${p}-sh`) + glow(`${p}-g`, 5) + shineDefs(p) +
    lin(`${p}-plate`, m.plate) + lin(`${p}-ptext`, m.ptext) + lin(`${p}-gem`, m.gem, 1, 1) + lin(`${p}-mount`, m.mount) +
    lin(`${p}-hi2`, [[0, "#FFFFFF"], [1, "#FFF1D6"]]) + (m.leaf ? lin(`${p}-leaf`, m.leaf, 1, 1) : "") + (m.wing ? lin(`${p}-wing`, m.wing, 1, 0) : "") + (m.card ? lin(`${p}-card`, m.card, 1, 1) : "");
}
const svgDoc = (label, style, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${label}">` +
  (style ? `<style>${style}${RM}</style>` : "") + `<defs>${defs}</defs>` + body + "</svg>\n";

// Small: bold band in the palette with the crest gem only.
function small(p, label, m, gemColor = true) {
  const W = 17, mid = r + 1.5 + W / 2;
  return svgDoc(label, "", lin(`${p}-band`, m.band, 0.25, 1) + lin(`${p}-gem`, m.gem, 1, 1) + lin(`${p}-mount`, m.mount) + shadow(`${p}-sh`),
    circle(mid + W / 2 + 1.5, NAVY, 3.2) + circle(mid, `url(#${p}-band)`, W) + circle(mid + W / 2 - 2, "#FFFFFF", 2, 'opacity=".45"') + circle(r + 0.8, NAVY, 3) +
    (m.inlay ? circle(mid, m.inlay, 3, 'opacity=".9"') : "") + (gemColor ? gem(p, cx, cy - mid, 13, true).replace(/<polygon class="gl"[^>]*\/>|<polygon[^>]*class="gl"[^>]*\/>/g, "") : ""));
}

/* ---------- the rings ---------- */
const big = (k, x, y, inner) => `<g transform="translate(${x},${y}) scale(${k}) translate(${-x},${-y})">${inner}</g>`;
const TOP = cy - MID; // y of the band's center line at the top
function build(p, label, m, parts, style) {
  return (isSmall) => isSmall ? small(p, label, m) : svgDoc(label, STYLE(style), defsFor(p, m), parts());
}
const haloRing = (p, m, w = 14, op = 0.45) => circle(MID, m.halo, w, `class="halo" opacity="${op}" filter="url(#${p}-g)"`);

export const COLLECTOR = {
  "collector-bronze": { name: "Bronze Collector", make: build("cb", "Bronze Collector ring", PAL.bronze, () =>
    band("cb", PAL.bronze) + engrave(72) + rivets([0, 45, 135, 180, 225, 315], "#F7C99B") + big(1.3, cx, TOP, shield("cb", cx, TOP, 1)) + plate("cb", "BRONZE", 100), {}) },
  "collector-silver": { name: "Silver Collector", make: build("cs", "Silver Collector ring", PAL.silver, () =>
    laurel("cs", 5, 18) + band("cs", PAL.silver) + engrave(72, "#1B2230", 0.22) + shine("cs") + gem("cs", cx, TOP, 16, true) + plate("cs", "SILVER", 100), { sweep: 4.2, gl: true }) },
  "collector-gold": { name: "Gold Collector", make: build("cg", "Gold Collector ring", PAL.gold, () =>
    haloRing("cg", PAL.gold, 12, 0.3) + laurel("cg", 7, 40) + band("cg", PAL.gold) + engrave(96, "#5A3A06", 0.22) + shine("cg") + gem("cg", cx, TOP + 1, 18, true) +
    twinkles([[-40, BAND_OUT + 18, 6, 1], [215, BAND_OUT + 16, 5, 2], [20, BAND_OUT + 20, 4.5, 3]]) + plate("cg", "GOLD", 92), { sweep: 3.4, tw: true, gl: true, halo: true }) },
  "collector-cobalt": { name: "Cobalt Collector", make: build("cc", "Cobalt Collector ring", PAL.cobalt, () =>
    haloRing("cc", PAL.cobalt, 16, 0.5) + wings("cc") + band("cc", PAL.cobalt) + rivets([45, 135, 225, 315], "#FFE38A") + shine("cc") + gem("cc", cx, TOP + 1, 18, true) +
    twinkles([[-30, BAND_OUT + 22, 6, 1], [210, BAND_OUT + 22, 6, 2], [62, BAND_OUT + 14, 4, 3]]) + plate("cc", "COBALT", 108), { sweep: 3, tw: true, gl: true, halo: true }) },
  "collector-prism": { name: "Prism Collector", make: build("cp", "Prism Collector ring", PAL.prism, () =>
    haloRing("cp", PAL.prism, 18, 0.55) + shards("cp", [-60, -30, 0, 30, 150, 180, 210, 240]) +
    `<g class="holo">${band("cp", PAL.prism)}</g>` + shine("cp") + gem("cp", cx, TOP + 2, 19, true) +
    twinkles([[-75, BAND_OUT + 24, 7, 1], [-115, BAND_OUT + 22, 5, 2], [45, BAND_OUT + 18, 5, 3], [135, BAND_OUT + 18, 5, 1]]) + plate("cp", "PRISM", 100), { sweep: 2.6, tw: true, gl: true, halo: true, spin: 6 }) },
};

export const WON = {
  "lb-champion": { name: "Champion", make: build("lc", "Champion ring", PAL.champion, () =>
    haloRing("lc", PAL.champion, 18, 0.55) + laurel("lc", 8, 46) + band("lc", PAL.champion) + engrave(96, "#5A3006", 0.2) + shine("lc") + big(1.4, cx, TOP - 2, trophy("lc", cx, TOP - 2)) +
    twinkles([[-55, BAND_OUT + 22, 7, 1], [-125, BAND_OUT + 22, 7, 2], [10, BAND_OUT + 22, 5, 3], [170, BAND_OUT + 22, 5, 1]]) + plate("lc", "CHAMPION", 132), { sweep: 2.6, tw: true, halo: true }) },
  "lb-podium": { name: "Podium", make: build("lp", "Podium ring", PAL.podium, () =>
    haloRing("lp", PAL.podium, 12, 0.3) + laurel("lp", 6, 30) + band("lp", PAL.podium) + engrave(72, "#13303A", 0.2) + shine("lp") + big(1.35, cx, TOP - 1, medal("lp", cx, TOP - 1)) + plate("lp", "PODIUM", 112), { sweep: 3.6, halo: true }) },
  "lb-top10": { name: "Top 10", make: build("lt", "Top 10 ring", PAL.top10, () =>
    laurel("lt", 4, 6) + band("lt", PAL.top10) + engrave(60, "#04282E", 0.25) + rivets([30, 150, 210, 330], "#B8FBF5") + shine("lt") + big(1.35, cx, TOP - 1, chevrons("lt", cx, TOP - 1)) + plate("lt", "TOP 10", 104), { sweep: 4.4 }) },
  potw: { name: "Pull of the Week", make: build("pw", "Pull of the Week ring", PAL.potw, () =>
    haloRing("pw", PAL.potw, 16, 0.5) + band("pw", PAL.potw) + rivets([45, 135, 225, 315], "#FFE07A") + shine("pw") + big(1.2, cx, TOP - 2, cardCrest("pw", cx, TOP - 2)) +
    twinkles([[-45, BAND_OUT + 20, 6, 1], [-135, BAND_OUT + 20, 6, 2], [25, BAND_OUT + 16, 4.5, 3], [155, BAND_OUT + 16, 4.5, 1]]) + plate("pw", "TOP PULL", 116), { sweep: 3, tw: true, halo: true, flash: true }) },
};

/* ---------- Level Rings, Levels 60 to 100 (Trevor, Dec 30 2026) ---------- */
// Heavy bolted plates riding on the band (Titan).
const plates = (p, degs) => degs.map((d) => { const a = 11; const P = (g, rr) => at(d + g, rr).map(f).join(","); const [x1, y1] = at(d - 6.5, MID + 1), [x2, y2] = at(d + 6.5, MID + 1);
  return `<g filter="url(#${p}-sh)"><path d="M${P(-a, BAND_IN)} L${P(-a, BAND_OUT + 3)} L${P(-a + 4, BAND_OUT + 9)} A${f(BAND_OUT + 9)},${f(BAND_OUT + 9)} 0 0,1 ${P(a - 4, BAND_OUT + 9)} L${P(a, BAND_OUT + 3)} L${P(a, BAND_IN)} A${BAND_IN},${BAND_IN} 0 0,0 ${P(-a, BAND_IN)}Z" fill="url(#${p}-mount)" stroke="${NAVY}" stroke-width="2"/>` +
    `<circle cx="${f(x1)}" cy="${f(y1)}" r="2.8" fill="#FF9D5C" stroke="${NAVY}" stroke-width="1"/><circle cx="${f(x2)}" cy="${f(y2)}" r="2.8" fill="#FF9D5C" stroke="${NAVY}" stroke-width="1"/></g>`; }).join("");
// Stars joined by fine lines around the band; the whole sky turns slowly (Celestial, Infinite).
const constellation = (n, color, line = 0.55) => { const pts = Array.from({ length: n }, (_, i) => at((360 / n) * i + (i % 2 ? 5 : -4), MID + (i % 3 - 1) * 3.4));
  return `<polygon points="${pts.map((q) => q.map(f).join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="1" opacity="${line}"/>` + pts.map(([x, y], i) => star4(x, y, i % 3 ? 3.4 : 5.6, i % 3 ? "#FFFFFF" : color)).join(""); };
// Bolts striking outward from the band (Immortal). Each one flashes on its own beat.
const bolts = (degs) => degs.map((d, i) => { const [x, y] = at(d, BAND_OUT - 1); return `<g transform="translate(${f(x)},${f(y)}) rotate(${d}) scale(${i % 2 ? 0.82 : 1.05})"><path class="bolt b${(i % 3) + 1}" d="M-3,-6 L13,-7 L10,-1.5 L27,-3 L8,8 L11,2 L-3,5Z" fill="#FFE45C" stroke="${NAVY}" stroke-width="1.4" stroke-linejoin="round"/></g>`; }).join("");
// Corona flames licking out from behind a black band (Eternal).
const corona = (p, n, k = 1) => Array.from({ length: n }, (_, i) => { const l = [20, 12, 23, 15, 18][i % 5] * k; const [x, y] = at((360 / n) * i, BAND_OUT - 4); return `<path transform="translate(${f(x)},${f(y)}) rotate(${f((360 / n) * i)})" d="M0,-9 C${f(l * 0.4)},-9 ${f(l * 0.6)},-2 ${f(l)},3 C${f(l * 0.55)},2 ${f(l * 0.45)},7 0,9Z" fill="url(#${p}-wing)"/>`; }).join("");
const SPIN2 = (cls, s, rev) => `.${cls}{animation:${cls}k ${s}s linear infinite;transform-origin:${cx}px ${cy}px}@keyframes ${cls}k{to{transform:rotate(${rev ? -360 : 360}deg)}}`;
const make2 = (p, label, m, parts, style, extra = "") => (isSmall) => isSmall ? small(p, label, m) : svgDoc(label, STYLE(style) + extra, defsFor(p, m), parts());

// A black band disappears at chat size, so the small Eternal ring keeps only the burning edge.
const EMBER = { ...PAL.eternal, band: [[0, "#FFD9BD"], [0.35, "#FF7A4D"], [0.7, "#A8325A"], [1, "#4A2A78"]], inlay: "#1D0F2C" };
export const LEVEL = {
  "level-titan": { name: "Titan", make: make2("lvt", "Titan ring", PAL.titan, () =>
    haloRing("lvt", PAL.titan, 14, 0.4) + band("lvt", PAL.titan) + engrave(72, "#12161F", 0.3) + shine("lvt") + plates("lvt", [-40, 0, 40, 140, 180, 220]) + gem("lvt", cx, TOP, 18, true) + plate("lvt", "TITAN", 96), { sweep: 3.4, gl: true, halo: true }) },
  "level-celestial": { name: "Celestial", make: make2("lvc", "Celestial ring", PAL.celestial, () =>
    haloRing("lvc", PAL.celestial, 18, 0.55) + wings("lvc") + band("lvc", { ...PAL.celestial, inlay: null }) + `<g class="sky">${constellation(18, "#FFD98A")}</g>` + shine("lvc") + gem("lvc", cx, TOP + 1, 18, true) +
    twinkles([[-50, BAND_OUT + 20, 6, 1], [-130, BAND_OUT + 20, 6, 2], [58, BAND_OUT + 15, 4.5, 3], [122, BAND_OUT + 15, 4.5, 1]]) + plate("lvc", "CELESTIAL", 132), { sweep: 3.6, tw: true, gl: true, halo: true }, SPIN2("sky", 40)) },
  "level-immortal": { name: "Immortal", make: make2("lvi", "Immortal ring", PAL.immortal, () =>
    haloRing("lvi", PAL.immortal, 20, 0.6) + bolts([-58, -30, 0, 32, 148, 180, 210, 238]) + band("lvi", { ...PAL.immortal, inlay: null }) + circle(MID, "#FFE45C", 2.6, 'class="arc" stroke-dasharray="34 12 8 20 52 16" filter="url(#lvi-g)"') + circle(MID, "#FFFFFF", 1.2, 'class="arc2" stroke-dasharray="10 40 26 30"') + shine("lvi") + gem("lvi", cx, TOP + 1, 19, true) +
    twinkles([[-72, BAND_OUT + 20, 6, 1], [-108, BAND_OUT + 20, 6, 2]]) + plate("lvi", "IMMORTAL", 128), { sweep: 2.8, tw: true, gl: true, halo: true },
    SPIN2("arc", 7) + SPIN2("arc2", 4.5, true) + ".bolt{animation:bolt 2.1s steps(1,end) infinite}.b2{animation-delay:-.7s}.b3{animation-delay:-1.4s}@keyframes bolt{0%,8%{opacity:1}12%{opacity:.35}16%,46%{opacity:1}70%,100%{opacity:.55}}") },
  "level-eternal": { name: "Eternal", make: (isSmall) => isSmall ? small("lve", "Eternal ring", EMBER) : make2("lve", "Eternal ring", PAL.eternal, () =>
    haloRing("lve", PAL.eternal, 24, 0.6) + `<g class="cor2" opacity=".55">${corona("lve", 15)}</g><g class="cor">${corona("lve", 20)}</g>` + band("lve", { ...PAL.eternal, inlay: null }) + circle(BAND_IN + 1.6, "#FFC9A0", 2.6, 'filter="url(#lve-g)"') + circle(BAND_OUT - 1, "#FF7A4D", 1.8) +
    `<g class="flare"><g transform="translate(${at(-38, MID).map(f).join(",")})">${star4(0, 0, 21, "#FFFFFF")}<circle r="7" fill="#FFF3E6"/></g></g>` + shine("lve") + gem("lve", cx, TOP + 1, 18, true) + plate("lve", "ETERNAL", 116), { sweep: 4, gl: true, halo: true },
    SPIN2("cor", 26) + SPIN2("cor2", 34, true) + SPIN2("flare", 14))(false) },
  "level-infinite": { name: "Infinite", make: make2("lvx", "Infinite ring", PAL.infinite, () =>
    haloRing("lvx", PAL.infinite, 24, 0.65) + shards("lvx", [-62, -36, 36, 144, 216, 242]) + wings("lvx") + `<g class="holo">${band("lvx", { ...PAL.infinite, inlay: null })}</g><g class="sky">${constellation(14, "#FFFFFF", 0.7)}</g>` + shine("lvx") +
    `<g class="moon"><g transform="translate(${at(20, BAND_OUT + 9).map(f).join(",")})"><circle r="6.5" fill="#FFE38A" stroke="${NAVY}" stroke-width="1.6"/><circle cx="-2" cy="-2" r="2" fill="#FFFFFF"/></g></g><g class="moon2"><g transform="translate(${at(200, BAND_OUT + 9).map(f).join(",")})"><circle r="5.5" fill="#7DF3EA" stroke="${NAVY}" stroke-width="1.6"/><circle cx="-1.6" cy="-1.6" r="1.7" fill="#FFFFFF"/></g></g>` +
    `<g filter="url(#lvx-sh)"><path d="M${cx - 27},${TOP + 7} L${cx - 32},${TOP - 16} L${cx - 15},${TOP - 7} L${cx},${TOP - 26} L${cx + 15},${TOP - 7} L${cx + 32},${TOP - 16} L${cx + 27},${TOP + 7}Z" fill="url(#lvx-leaf)" stroke="${NAVY}" stroke-width="2" stroke-linejoin="round"/></g>` + gem("lvx", cx, TOP + 5, 17, true) +
    twinkles([[-75, BAND_OUT + 24, 6, 1], [-105, BAND_OUT + 24, 6, 2], [48, BAND_OUT + 18, 5, 3], [132, BAND_OUT + 18, 5, 1]]) + plate("lvx", "INFINITE", 116), { sweep: 2.4, tw: true, gl: true, halo: true, spin: 7 },
    SPIN2("sky", 30, true) + SPIN2("moon", 9) + SPIN2("moon2", 13, true)) },
};
