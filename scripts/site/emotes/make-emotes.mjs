// Builds the Pack Pass animated emotes for Latch & the BitBots from the reference spec (characters.mjs).
//   node scripts/site/emotes/make-emotes.mjs [characterId ...]
// Writes public/site/img/pass/emotes/<id>-<emote>.svg. Each file is a self-contained animated SVG
// (CSS keyframes, no scripts, no external files) that loops seamlessly and holds a clean still pose
// under prefers-reduced-motion.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { uncenter } from "./center-bitbots.mjs";
import { join } from "node:path";
import { CHARACTERS, EMOTES } from "./characters.mjs";

const SRC = "public/site/assets";
const OUT = "public/site/img/pass/emotes";
const IDLE_OUT = "public/site/img/idles"; // <character>-<aura|play|hype>.svg (app/lib/cardbit-levels.ts IDLE_STYLES)
const LOOP = 2.4; // seconds, every emote

// ---------- base art ----------
function baseParts(c) {
  if (c.raster) {
    // Transparent cut of the approved Latch render (scripts/site/emotes/art), on the Friends-style backdrop.
    const b64 = readFileSync(join("scripts/site/emotes/art", `${c.id}-cut.webp`)).toString("base64");
    const r = c.colors.rim;
    const defs = `<radialGradient id="bg-${c.id}" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="${c.colors.deep}"/><stop offset="1" stop-color="#121426"/></radialGradient>
<pattern id="grid-${c.id}" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="${r}" stroke-opacity=".10" stroke-width="1"/></pattern>`;
    return {
      bg: `<rect width="256" height="256" fill="url(#bg-${c.id})"/><rect width="256" height="256" fill="url(#grid-${c.id})"/>`,
      body: `<ellipse cx="128" cy="222" rx="62" ry="8" fill="#000" opacity=".3"/><image href="data:image/webp;base64,${b64}" x="42" y="44" width="172" height="180"/>`,
      defs,
    };
  }
  let svg = readFileSync(join(SRC, c.base), "utf8")
    .replace(/<metadata>[\s\S]*?<\/metadata>/g, "")
    .replace(/\s+xmlns:c2pa="[^"]*"/, "");
  // Centering wrapper (center-bitbots.mjs, Dec 18 2026): unwrap it here; emoteSvg applies the same shift through `fit`.
  svg = uncenter(svg);
  const defs = (svg.match(/<defs>[\s\S]*?<\/defs>/) || [""])[0];
  const inner = svg.slice(svg.indexOf("</defs>") + 7, svg.lastIndexOf("</svg>"));
  // inner = <g clip-path=...> bgRect gridRect ...body... </g>
  const open = inner.match(/<g clip-path="[^"]*">/)[0];
  let rest = inner.slice(inner.indexOf(open) + open.length, inner.lastIndexOf("</g>"));
  const els = rest.split(/(?=<)/);
  const bg = [], body = [], face = [];
  let i = 0;
  for (const e of els) {
    if (!e.trim()) continue;
    if (i < 2 && e.startsWith("<rect width=\"256\"")) { bg.push(e); i++; continue; }
    i = 2;
    if (c.blinkEyes && c.blinkEyes.some((s) => e.startsWith("<" + s))) {
      // Idles keep the starter face; its two eye marks blink.
      body.push(`<g class="blink" style="transform-origin:${c.face.cx}px ${c.face.eyeY}px">${e}</g>`);
      continue;
    }
    if (c.strip.some((s) => e.startsWith("<" + s))) { face.push(e); continue; }
    body.push(e);
  }
  // Keep the shared ids unique per emote file is unnecessary (one character per file).
  return { bg: bg.join(""), body: body.join(""), face: face.join(""), defs: defs.replace(/^<defs>|<\/defs>$/g, "") };
}

// ---------- shapes ----------
const HEART = "M0,8 C-12,0 -11,-9 -5.5,-9 C-2.5,-9 -1,-7 0,-5 C1,-7 2.5,-9 5.5,-9 C11,-9 12,0 0,8 Z";
const PARTICLE = {
  fire: (c) => `<path d="M0,-12 C6,-4 8,2 4,8 C2,11 -2,11 -4,8 C-8,2 -6,-4 0,-12 Z" fill="${c.colors.rim}"/><path d="M0,-4 C3,0 4,3 2,6 C1,7 -1,7 -2,6 C-4,3 -3,0 0,-4 Z" fill="${c.colors.pop}"/>`,
  water: (c) => `<path d="M0,-11 C5,-3 8,2 8,5 A8,8 0 0 1 -8,5 C-8,2 -5,-3 0,-11 Z" fill="${c.colors.rim}"/><ellipse cx="-3" cy="3" rx="2" ry="3" fill="${c.colors.pop}" opacity=".8"/>`,
  grass: (c) => `<path d="M0,-11 C8,-6 8,6 0,11 C-8,6 -8,-6 0,-11 Z" fill="${c.colors.rim}"/><path d="M0,-8 V9" stroke="${c.colors.deep}" stroke-width="1.6"/>`,
  electric: (c) => `<polygon points="3,-12 -6,2 0,2 -3,12 7,-3 1,-3 5,-12" fill="${c.colors.accent}" stroke="#fff" stroke-width="1"/>`,
  ice: (c) => `<g stroke="${c.colors.accent}" stroke-width="2.6" stroke-linecap="round"><path d="M0,-10 V10 M-8.7,-5 L8.7,5 M-8.7,5 L8.7,-5"/><path d="M-3,-7 L0,-4 L3,-7 M-3,7 L0,4 L3,7" stroke-width="1.8"/></g>`,
  crystal: (c) => `<polygon points="0,-12 6,0 0,12 -6,0" fill="${c.colors.accent}"/><polygon points="0,-12 6,0 0,0" fill="${c.colors.pop}" opacity=".8"/>`,
  ghost: (c) => `<path d="M-7,6 V-2 A7,7 0 0 1 7,-2 V6 L4,3 L1,6 L-2,3 L-5,6 Z" fill="${c.colors.accent}" opacity=".9"/><rect x="-4" y="-3" width="2" height="3" fill="${c.colors.deep}"/><rect x="2" y="-3" width="2" height="3" fill="${c.colors.deep}"/>`,
  wind: (c) => `<path d="M-10,0 C-4,-8 8,-8 8,0 C8,5 2,6 0,2" stroke="${c.colors.accent}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  dragon: (c) => `<path d="M0,-12 C6,-4 8,2 4,8 C2,11 -2,11 -4,8 C-8,2 -6,-4 0,-12 Z" fill="${c.colors.rim}"/><path d="M0,-4 C3,0 4,3 2,6 C1,7 -1,7 -2,6 C-4,3 -3,0 0,-4 Z" fill="${c.colors.pop}"/>`,
  card: (c) => `<rect x="-6" y="-9" width="12" height="17" rx="2" fill="#141820" stroke="${c.colors.rim}" stroke-width="2.4"/><rect x="2" y="-11" width="4" height="4" fill="${c.colors.rim}"/>`,
  gold: (c) => `<circle r="8" fill="${c.colors.rim}" stroke="${c.colors.deep}" stroke-width="2"/><path d="M-2,-4 H2 M0,-4 V4 M-2,4 H2" stroke="${c.colors.deep}" stroke-width="2"/>`,
  holo: (c) => `<polygon points="0,-11 3,-3 11,0 3,3 0,11 -3,3 -11,0 -3,-3" fill="${c.colors.pop}"/><polygon points="0,-6 1.6,-1.6 6,0 1.6,1.6 0,6 -1.6,1.6 -6,0 -1.6,-1.6" fill="${c.colors.accent}"/>`,
  // Wave 2 (Dec 4 2026)
  earth: (c) => `<polygon points="-8,-6 -1,-10 8,-5 9,4 2,9 -7,7" fill="${c.colors.rim}" stroke="${c.colors.deep}" stroke-width="1.6"/><rect x="-2" y="-3" width="4" height="4" fill="${c.colors.accent}"/>`,
  sound: (c) => `<rect x="2" y="-11" width="3" height="16" fill="${c.colors.accent}"/><ellipse cx="-1" cy="6" rx="6" ry="4.5" fill="${c.colors.accent}"/><path d="M5,-11 Q12,-8 10,-2 Q8,-6 5,-6 Z" fill="${c.colors.accent}"/>`,
  toxic: (c) => `<circle r="8" fill="${c.colors.rim}" opacity=".85"/><circle cx="-3" cy="-3" r="2.5" fill="#fff" opacity=".8"/><circle cx="9" cy="-8" r="3" fill="${c.colors.pop}"/>`,
  bug: (c) => `<ellipse rx="6" ry="8" fill="${c.colors.rim}"/><path d="M0,-8 V8" stroke="${c.colors.deep}" stroke-width="1.6"/><path d="M-3,-8 L-6,-12 M3,-8 L6,-12" stroke="${c.colors.accent}" stroke-width="1.6" stroke-linecap="round"/>`,
  fighting: (c) => `<polygon points="0,-12 3,-4 12,-4 5,2 8,11 0,6 -8,11 -5,2 -12,-4 -3,-4" fill="${c.colors.accent}" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/>`,
  steel: (c) => `<polygon points="0,-10 8.7,-5 8.7,5 0,10 -8.7,5 -8.7,-5" fill="${c.colors.rim}" stroke="${c.colors.deep}" stroke-width="1.6"/><circle r="3.5" fill="${c.colors.pop}"/>`,
  night: (c) => `<path d="M-2,-10 A10,10 0 1 0 8,6 A8,8 0 1 1 -2,-10 Z" fill="${c.colors.accent}"/><rect x="6" y="-10" width="3" height="3" fill="${c.colors.rim}"/>`,
  psychic: (c) => `<circle r="8" fill="none" stroke="${c.colors.rim}" stroke-width="3" stroke-dasharray="8 4"/><rect x="-2" y="-2" width="4" height="4" fill="${c.colors.pop}"/>`,
  shadow: (c) => `<path d="M0,-12 C6,-4 8,2 4,8 C2,11 -2,11 -4,8 C-8,2 -6,-4 0,-12 Z" fill="${c.colors.rim}"/><path d="M0,-4 C3,0 4,3 2,6 C1,7 -1,7 -2,6 C-4,3 -3,0 0,-4 Z" fill="#1a0a10"/>`,
  mythic: (c) => `<polygon points="0,-11 3,-3 11,0 3,3 0,11 -3,3 -11,0 -3,-3" fill="${c.colors.rim}"/><polygon points="0,-6 1.6,-1.6 6,0 1.6,1.6 0,6 -1.6,1.6 -6,0 -1.6,-1.6" fill="${c.colors.accent}"/>`,
};
const sparkle = (fill) => `<polygon points="0,-9 2.2,-2.2 9,0 2.2,2.2 0,9 -2.2,2.2 -9,0 -2.2,-2.2" fill="${fill}"/>`;

// ---------- faces ----------
// All faces use the screen-glyph look: white marks on the dark screen, like the starter icons.
function eyes(kind, c, cls = "") {
  const { cx, eyeY: y, dx, eyeW: w } = c.face;
  const L = cx - dx, R = cx + dx;
  const g = (inner) => `<g class="${cls}">${inner}</g>`;
  switch (kind) {
    case "squint": // > <
      return g(`<path d="M${L - 9},${y - 8} L${L + 7},${y} L${L - 9},${y + 8}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M${R + 9},${y - 8} L${R - 7},${y} L${R + 9},${y + 8}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
    case "happy": // ^ ^
      return g(`<path d="M${L - 10},${y + 5} L${L},${y - 6} L${L + 10},${y + 5}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M${R - 10},${y + 5} L${R},${y - 6} L${R + 10},${y + 5}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
    case "heart":
      return g(`<g class="beat" style="transform-origin:${L}px ${y}px"><path d="${HEART}" transform="translate(${L},${y + 1}) scale(${w / 20})" fill="#FF4D8D" stroke="#fff" stroke-width="1.6"/></g>
<g class="beat" style="transform-origin:${R}px ${y}px"><path d="${HEART}" transform="translate(${R},${y + 1}) scale(${w / 20})" fill="#FF4D8D" stroke="#fff" stroke-width="1.6"/></g>`);
    case "star":
      return g([L, R].map((x) => `<g class="beat" style="transform-origin:${x}px ${y}px"><polygon transform="translate(${x},${y}) scale(${w / 20})" points="0,-11 3,-3.5 11,-3.5 4.5,1.5 7,10 0,5 -7,10 -4.5,1.5 -11,-3.5 -3,-3.5" fill="#FFD24D" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></g>`).join(""));
    case "sad": // closed, drooping arcs
      return g(`<path d="M${L - 10},${y - 2} Q${L},${y + 8} ${L + 10},${y - 2}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" transform="rotate(-12 ${L} ${y})"/>
<path d="M${R - 10},${y - 2} Q${R},${y + 8} ${R + 10},${y - 2}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" transform="rotate(12 ${R} ${y})"/>`);
    case "shades": { // pixel sunglasses with a sliding glint
      const gw = w + 16, h = w * 0.95, top = y - h / 2 - 1;
      const lens = (x) => `<path d="M${x - gw / 2},${top} H${x + gw / 2} V${top + h * 0.55} Q${x + gw / 2},${top + h} ${x + gw * 0.15},${top + h} H${x - gw * 0.15} Q${x - gw / 2},${top + h} ${x - gw / 2},${top + h * 0.55} Z"/>`;
      return g(`<g class="shades" style="transform-origin:${cx}px ${y}px"><path d="M${L - gw / 2 - 6},${top + 2} H${R + gw / 2 + 6}" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
<g fill="#07080c" stroke="#fff" stroke-width="3" stroke-linejoin="round">${lens(L)}${lens(R)}</g>
<clipPath id="shade-clip">${lens(L)}${lens(R)}</clipPath>
<g clip-path="url(#shade-clip)"><g class="glint"><path d="M${L - gw},${top + h + 4} L${L - gw / 2 + 4},${top - 4}" stroke="#fff" stroke-width="6" opacity=".9"/><path d="M${L - gw + 11},${top + h + 4} L${L - gw / 2 + 15},${top - 4}" stroke="#fff" stroke-width="2.5" opacity=".6"/></g></g></g>`);
    }
    case "side": // looking up and to the side, pupils drifting
      return g(`<circle cx="${L}" cy="${y}" r="${w / 2}" fill="#fff"/><circle cx="${R}" cy="${y}" r="${w / 2}" fill="#fff"/>
<g class="look"><circle cx="${L + 3}" cy="${y - 3}" r="4" fill="#141820"/><circle cx="${R + 3}" cy="${y - 3}" r="4" fill="#141820"/></g>`);
    case "wink": // left ^ closed, right open
      return g(`<path d="M${L - 10},${y + 5} L${L},${y - 6} L${L + 10},${y + 5}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="${R}" cy="${y}" r="${w / 2}" fill="#fff"/>`);
    case "content": // closed, upturned arcs (calm, cozy)
      return g(`<path d="M${L - 10},${y + 1} Q${L},${y - 7} ${L + 10},${y + 1}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>
<path d="M${R - 10},${y + 1} Q${R},${y - 7} ${R + 10},${y + 1}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>`);
    case "wide":
      return g(`<circle cx="${L}" cy="${y}" r="${w / 2 + 1}" fill="#fff"/><circle cx="${R}" cy="${y}" r="${w / 2 + 1}" fill="#fff"/>
<circle class="pupil" cx="${L}" cy="${y}" r="3.6" fill="#141820"/><circle class="pupil" cx="${R}" cy="${y}" r="3.6" fill="#141820"/>`);
  }
}
function mouth(kind, c, cls = "") {
  const { cx, mouthY: y } = c.face;
  switch (kind) {
    case "open": // big D
      return `<g class="${cls}" style="transform-origin:${cx}px ${y}px"><path d="M${cx - 13},${y - 3} H${cx + 13} Q${cx + 13},${y + 15} ${cx},${y + 15} Q${cx - 13},${y + 15} ${cx - 13},${y - 3} Z" fill="#3a0d1c" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>
<path d="M${cx - 6},${y + 10} Q${cx},${y + 4} ${cx + 6},${y + 10} Q${cx},${y + 14} ${cx - 6},${y + 10} Z" fill="#FF6F91"/></g>`;
    case "smile":
      return `<path d="M${cx - 8},${y - 1} Q${cx},${y + 8} ${cx + 8},${y - 1}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    case "frown":
      return `<path d="M${cx - 8},${y + 6} Q${cx},${y - 2} ${cx + 8},${y + 6}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    case "smirk":
      return `<path d="M${cx - 9},${y + 2} Q${cx + 2},${y + 6} ${cx + 10},${y - 3}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    case "flat":
      return `<path d="M${cx - 7},${y + 3} H${cx + 5}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    case "teeth": // chattering: a white zigzag in a dark mouth
      return `<rect x="${cx - 14}" y="${y - 2}" width="28" height="13" rx="4" fill="#141820" stroke="#fff" stroke-width="3"/><path d="M${cx - 11},${y + 4.5} l3.6,-4 l3.6,8 l3.6,-8 l3.6,8 l3.6,-8 l3.6,8" stroke="#fff" stroke-width="2.2" fill="none" stroke-linejoin="round"/>`;
    case "o":
      return `<g class="${cls}" style="transform-origin:${cx}px ${y + 3}px"><ellipse cx="${cx}" cy="${y + 3}" rx="6" ry="8" fill="#141820" stroke="#fff" stroke-width="3.5"/></g>`;
  }
}
const blush = (c) => {
  const { cx, eyeY: y, dx } = c.face;
  return `<g class="blush" fill="#FF6F91" opacity=".75"><rect x="${cx - dx - 14}" y="${y + 11}" width="9" height="4" rx="2"/><rect x="${cx - dx - 4}" y="${y + 11}" width="5" height="4" rx="2" opacity=".6"/>
<rect x="${cx + dx + 5}" y="${y + 11}" width="9" height="4" rx="2"/><rect x="${cx + dx - 1}" y="${y + 11}" width="5" height="4" rx="2" opacity=".6"/></g>`;
};
// Raster Latch: cover the starter face with a screen-colored patch first.
const patch = (c, layer = false) => {
  if (!c.raster) return "";
  if (layer) { const p = c.face.patch; return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="8" fill="url(#patch-g)" filter="url(#patch-f)"/>`; }
  const p = c.face.patch;
  // p.fill = the screen color of a ChatGPT-made BitBot (Dec 12 2026); Latch's grey screen otherwise.
  const [s0, s1] = p.fill ? [p.fill, p.fill] : ["#35373d", "#25292e"];
  return `<defs><linearGradient id="patch-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${s0}"/><stop offset="1" stop-color="${s1}"/></linearGradient>
<filter id="patch-f" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>
<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="8" fill="url(#patch-g)" filter="url(#patch-f)"/>`;
};

// ---------- particles ----------
// n particles that fly from (ox,oy) along angles; each loops with a stagger.
function burst(c, { n = 8, ox, oy, dist = 70, spread = 360, start = -90, size = 1, cls = "fly", delayStep, shape }) {
  const out = [];
  const draw = shape || PARTICLE[c.element];
  for (let i = 0; i < n; i++) {
    const a = ((start - spread / 2 + (spread / n) * (i + 0.5)) * Math.PI) / 180;
    const dx = Math.round(Math.cos(a) * dist), dy = Math.round(Math.sin(a) * dist);
    const d = ((delayStep ?? LOOP / n) * i).toFixed(2);
    const rot = Math.round((a * 180) / Math.PI + 90);
    out.push(`<g transform="translate(${ox},${oy})"><g class="${cls}" style="--dx:${dx}px;--dy:${dy}px;--r:${rot}deg;animation-delay:-${d}s"><g transform="scale(${size})">${draw(c)}</g></g></g>`);
  }
  return out.join("\n");
}
function rise(c, { n = 3, xs, y0 = 210, h = 120, size = 1, shape, cls = "rise" }) {
  const draw = shape || PARTICLE[c.element];
  return xs.slice(0, n).map((x, i) => {
    const d = ((LOOP / n) * i).toFixed(2);
    return `<g transform="translate(${x},${y0})"><g class="${cls}" style="--h:-${h}px;--sway:${i % 2 ? 8 : -8}px;animation-delay:-${d}s"><g transform="scale(${size})">${draw(c)}</g></g></g>`;
  }).join("\n");
}
const heartShape = (c) => () => `<path d="${HEART}" fill="#FF4D8D" stroke="#fff" stroke-width="1.2"/><g transform="translate(7,-8) scale(.45)">${PARTICLE[c.element](c)}</g>`;

// ---------- idle animations ----------
export const IDLES = [
  { id: "idle-play", name: "Playful", note: "Looks around, giggles and winks, swaying and hopping." },
  { id: "idle-hype", name: "Hyped", note: "Pumps up with three jumps and an element burst, then puts on shades and nods." },
  { id: "idle-aura", name: "Aura", note: "Floats and blinks while its element drifts up around it." },
];
const IDLE = 6; // seconds, every idle
const IDLE_CSS = `.fl{opacity:0}.fl .shades,.fl .look,.fl .chomp{animation-duration:${IDLE}s}
.p0{animation:p0 ${IDLE}s steps(1) infinite}@keyframes p0{0%{opacity:1}25%{opacity:0}92%{opacity:1}}
.p1{animation:p1 ${IDLE}s steps(1) infinite}@keyframes p1{0%{opacity:0}25%{opacity:1}50%{opacity:0}}
.p2{animation:p2 ${IDLE}s steps(1) infinite}@keyframes p2{0%{opacity:0}50%{opacity:1}72%{opacity:0}}
.p3{animation:p3 ${IDLE}s steps(1) infinite}@keyframes p3{0%{opacity:0}72%{opacity:1}92%{opacity:0}}
.iplay{animation:iplay ${IDLE}s ease-in-out infinite}
@keyframes iplay{0%,20%{transform:rotate(0) translateY(0)}30%{transform:rotate(-7deg)}40%{transform:rotate(7deg)}48%{transform:rotate(0)}
53%{transform:translateY(3px) scale(1.05,.94)}57%{transform:translateY(-16px) scale(.97,1.04)}61%{transform:translateY(0) scale(1.04,.95)}
65%{transform:translateY(-10px)}69%{transform:translateY(0) scale(1)}76%{transform:rotate(-5deg) translateX(-3px)}88%{transform:rotate(-5deg) translateX(-3px)}94%,100%{transform:rotate(0)}}
.pfx{animation:pfx ${IDLE}s steps(1) infinite}@keyframes pfx{0%{opacity:0}50%{opacity:1}72%{opacity:0}}
.h0{animation:h0 ${IDLE}s steps(1) infinite}@keyframes h0{0%{opacity:1}18%{opacity:0}88%{opacity:1}}
.h1{animation:h1 ${IDLE}s steps(1) infinite}@keyframes h1{0%{opacity:0}18%{opacity:1}55%{opacity:0}}
.h2{animation:h2 ${IDLE}s steps(1) infinite}@keyframes h2{0%{opacity:0}55%{opacity:1}88%{opacity:0}}
.ihype{animation:ihype ${IDLE}s cubic-bezier(.3,0,.3,1) infinite}
@keyframes ihype{0%,16%{transform:translateY(0) scale(1)}20%{transform:translateY(4px) scale(1.07,.92)}26%{transform:translateY(-24px) scale(.95,1.06)}32%{transform:translateY(0) scale(1.06,.93)}
37%{transform:translateY(-20px) scale(.96,1.05)}43%{transform:translateY(0) scale(1.05,.94)}48%{transform:translateY(-14px)}54%{transform:translateY(0) scale(1)}
62%{transform:rotate(-4deg) translateY(2px)}68%{transform:rotate(0) translateY(-2px)}74%{transform:rotate(-4deg) translateY(2px)}80%{transform:rotate(0)}100%{transform:none}}
.hfx{animation:hfx ${IDLE}s steps(1) infinite}@keyframes hfx{0%{opacity:0}18%{opacity:1}55%{opacity:0}}
.ox{animation:ox ${IDLE}s ease-in-out infinite}@keyframes ox{0%,100%{transform:translateX(-96px)}50%{transform:translateX(96px)}}
.oy{animation:oyf ${IDLE}s ease-in-out infinite}.oy.ob{animation-name:oyb}
@keyframes oyf{0%,50%,100%{transform:translateY(0) scale(1);opacity:1}25%{transform:translateY(22px) scale(1.25);opacity:1}75%{transform:translateY(-22px) scale(.7);opacity:0}}
@keyframes oyb{0%,50%,100%{opacity:0}25%{opacity:0}75%{transform:translateY(-22px) scale(.7);opacity:.75}}
.glowp{animation:glowp 3s ease-in-out infinite;opacity:.25}@keyframes glowp{0%,100%{opacity:.18;transform:scale(.9)}50%{opacity:.4;transform:scale(1.1)}}
.glowp,.ox,.oy{transform-box:fill-box;transform-origin:center}
.ifloat{animation:ifloat 4.8s ease-in-out infinite}
@keyframes ifloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
.blink{animation:blink 4.8s linear infinite}
@keyframes blink{0%,44%,50%,100%{transform:scaleY(1)}47%{transform:scaleY(.1)}}
@media (prefers-reduced-motion:reduce){.p0,.h0{opacity:1!important}}`;


// ---------- winter props (Dec 5 2026) ----------
const snowflake = () => `<g stroke="#F4FBFF" stroke-width="2.4" stroke-linecap="round"><path d="M0,-9 V9 M-7.8,-4.5 L7.8,4.5 M-7.8,4.5 L7.8,-4.5"/><path d="M-2.6,-6.4 L0,-3.8 L2.6,-6.4 M-2.6,6.4 L0,3.8 L2.6,6.4" stroke-width="1.6"/></g>`;
const snowballShape = () => `<circle r="13" fill="#F4FBFF" stroke="#9FC8E6" stroke-width="2"/><path d="M-6,-5 A8,8 0 0 1 4,-8" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="4" cy="5" r="2" fill="#C8E3F5"/><circle cx="-5" cy="3" r="1.5" fill="#C8E3F5"/>`;
// Knit beanie in Cardbit cobalt + apricot with an ivory pom-pom, sitting on the crown.
function beanie(c) {
  // Pulled down over the top of the screen, just above the eyes, so it sits on every head shape.
  const x = c.face.cx, y = c.face.eyeY - (c.raster ? 24 : 26), w = c.raster ? 96 : 82;
  const knit = Array.from({ length: 7 }, (_, i) => `<path d="M${(x - w / 2 + 8 + i * ((w - 16) / 6)).toFixed(1)},${y - 4} v-26" stroke="#2F45D8" stroke-width="2" opacity=".55"/>`).join("");
  return `<g class="hat"><path d="M${x - w / 2 + 4},${y} C${x - w / 2 + 2},${y - 44} ${x + w / 2 - 2},${y - 44} ${x + w / 2 - 4},${y} Z" fill="#4057F5" stroke="#17213B" stroke-width="3" stroke-linejoin="round"/>${knit}
<path d="M${x - w / 2 + 12},${y - 24} Q${x},${y - 30} ${x + w / 2 - 12},${y - 24}" stroke="#FFB65C" stroke-width="5" fill="none"/>
<rect x="${x - w / 2 - 2}" y="${y - 6}" width="${w + 4}" height="16" rx="7" fill="#FAF8F3" stroke="#17213B" stroke-width="3"/>
${Array.from({ length: 9 }, (_, i) => `<path d="M${(x - w / 2 + 6 + i * ((w - 8) / 8)).toFixed(1)},${y - 2} v8" stroke="#C9C2B4" stroke-width="2"/>`).join("")}
<g class="pom" style="transform-origin:${x}px ${y - 38}px"><circle cx="${x}" cy="${y - 40}" r="10" fill="#FAF8F3" stroke="#17213B" stroke-width="3"/><circle cx="${x - 3}" cy="${y - 43}" r="3" fill="#fff"/></g></g>`;
}
// Santa Hat (Dec 2026 holiday event: earned by opening 25 paid packs; app/site/engage/santa-hat.server.ts). Drawn on the
// BitBot's head inside the body group, so it rides along with every idle. Same anchor as the Cozy beanie (just above the eyes).
function santaHat(c) {
  const x = c.face.cx, y = c.face.eyeY - (c.raster ? 24 : 26), w = c.raster ? 100 : 86, L = x - w / 2, R = x + w / 2;
  const tipX = R + 14, tipY = y - 30; // the cone flops over to the right; the pom hangs past the head
  return `<g class="santa"><path d="M${L + 4},${y} C${L + 6},${y - 40} ${x - 8},${y - 58} ${x + 10},${y - 58} C${x + 30},${y - 58} ${R + 6},${y - 50} ${tipX},${tipY} C${R - 2},${y - 36} ${R - 8},${y - 20} ${R - 4},${y} Z" fill="#D9303D" stroke="#5C0A12" stroke-width="3" stroke-linejoin="round"/>
<path d="M${x + 10},${y - 58} C${x + 30},${y - 58} ${R + 6},${y - 50} ${tipX},${tipY} C${R - 2},${y - 36} ${R - 8},${y - 20} ${R - 4},${y} L${x + 14},${y} C${x + 18},${y - 24} ${x + 16},${y - 44} ${x + 10},${y - 58} Z" fill="#000" opacity=".18"/>
<path d="M${L + 14},${y - 8} C${L + 16},${y - 30} ${x - 12},${y - 48} ${x + 2},${y - 52}" stroke="#fff" stroke-opacity=".35" stroke-width="4" fill="none" stroke-linecap="round"/>
<rect x="${L - 3}" y="${y - 7}" width="${w + 6}" height="17" rx="8.5" fill="#FAF8F3" stroke="#17213B" stroke-width="3"/>
${Array.from({ length: 7 }, (_, i) => `<circle cx="${(L + 6 + i * ((w - 6) / 6)).toFixed(1)}" cy="${y + 1 + (i % 2 ? -2 : 2)}" r="2.6" fill="#C9C2B4"/>`).join("")}
<circle cx="${tipX}" cy="${tipY + 4}" r="11" fill="#FAF8F3" stroke="#17213B" stroke-width="3"/><circle cx="${tipX - 3}" cy="${tipY}" r="3.4" fill="#fff"/></g>`;
}
// Icicles hang from the top of the round emote, like a frosty window, so they fit every body shape.
function icicles() {
  const xs = [58, 76, 94, 112, 130, 148, 166, 184, 200];
  return `<g class="ice-hang"><path d="M30,40 Q128,-6 226,40 L226,0 L30,0 Z" fill="#F4FBFF" opacity=".95"/>${xs.map((x, i) => { const top = 40 - Math.round(46 * Math.sin(((x - 30) / 196) * Math.PI) * 0.5); return `<path d="M${x - 6},${top} L${x},${top + 14 + (i % 3) * 7} L${x + 6},${top} Z" fill="#DDF4FF" stroke="#8FD0F2" stroke-width="1.4" stroke-linejoin="round"/>`; }).join("")}</g>`;
}
const WINTER_CSS = `.sb-arc{animation:sbarc ${LOOP}s cubic-bezier(.3,.6,.5,1) infinite;opacity:0}
@keyframes sbarc{0%{transform:translate(0,0) rotate(0);opacity:0}6%{opacity:1}40%{transform:translate(160px,-150px) rotate(300deg);opacity:1}41%,100%{transform:translate(160px,-150px) rotate(300deg);opacity:0}}
.sb-poof{animation:sbpoof ${LOOP}s ease-out infinite;opacity:0}
@keyframes sbpoof{0%,39%{transform:scale(.2);opacity:0}42%{transform:scale(1.15);opacity:1}62%{transform:scale(1.35);opacity:0}100%{opacity:0}}
.sb-chip{animation:sbchip ${LOOP}s ease-out infinite;opacity:0}
@keyframes sbchip{0%,40%{transform:translate(0,0) scale(.3);opacity:0}44%{opacity:1}72%{transform:translate(var(--dx),var(--dy)) scale(1);opacity:0}100%{opacity:0}}
.drift{animation:rain ${LOOP * 2}s linear infinite;opacity:0}
.pom{animation:pom ${LOOP}s ease-in-out infinite}
@keyframes pom{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}
.chatter{animation:chatter ${LOOP / 12}s steps(2) infinite}
@keyframes chatter{0%{transform:translateX(-1.5px)}100%{transform:translateX(1.5px)}}
.breath{animation:breath ${LOOP}s ease-out infinite;opacity:0}
@keyframes breath{0%{transform:translate(0,0) scale(.4);opacity:0}15%{opacity:.9}100%{transform:translate(34px,-26px) scale(1.3);opacity:0}}
.sb-poof,.pom{transform-box:fill-box;transform-origin:center}
@media (prefers-reduced-motion:reduce){.sb-arc,.sb-poof,.sb-chip,.breath,.drift{opacity:0!important}}`;

// ---------- emote recipes ----------
// Signature move per element for Hype; shared vocabulary everywhere else, colored and shaped per character.
function hypeSignature(c) {
  const top = { x: c.face.cx, y: 70 };
  switch (c.element) {
    case "electric":
      return `<g class="flash"><rect width="256" height="256" fill="${c.colors.accent}" opacity=".18"/></g>
<g class="strike"><polygon points="70,10 54,48 66,48 50,92 86,40 72,40 84,10" fill="${c.colors.accent}" stroke="#fff" stroke-width="2"/></g>
<g class="strike s2"><polygon points="196,6 182,44 194,44 178,84 214,34 200,34 212,6" fill="${c.colors.accent}" stroke="#fff" stroke-width="2"/></g>`;
    case "fire": case "dragon":
      return `<g class="flare" style="transform-origin:${top.x}px 110px">${[0, 1, 2].map((i) => `<g transform="translate(${top.x - 26 + i * 26},${78 - (i === 1 ? 14 : 0)}) scale(${i === 1 ? 2.2 : 1.6})">${PARTICLE.fire(c)}</g>`).join("")}</g>`;
    case "water":
      return `<g class="ring"><ellipse cx="${c.face.cx}" cy="222" rx="40" ry="8" fill="none" stroke="${c.colors.accent}" stroke-width="3"/></g><g class="ring r2"><ellipse cx="${c.face.cx}" cy="222" rx="40" ry="8" fill="none" stroke="${c.colors.rim}" stroke-width="2"/></g>`;
    case "grass":
      return `<g class="spin" style="transform-origin:${c.face.cx}px 140px">${burst(c, { n: 6, ox: c.face.cx, oy: 140, dist: 82, cls: "still", size: 1.1 })}</g>`;
    case "ice":
      return `<g class="frost"><circle cx="${c.face.cx}" cy="140" r="96" fill="none" stroke="${c.colors.accent}" stroke-width="3" stroke-dasharray="4 10"/></g>`;
    case "crystal":
      return ""; // handled as an RGB glitch on the whole body
    case "ghost":
      return "";
    case "wind":
      return `<g class="gust"><path d="M24,92 H84 M14,116 H70 M180,170 H240 M190,194 H246" stroke="${c.colors.accent}" stroke-width="5" stroke-linecap="round"/></g>`;
    default: // card / gold / holo
      return `<g class="fan" style="transform-origin:${c.face.cx}px 200px">${[-34, -12, 12, 34].map((r) => `<g transform="rotate(${r} ${c.face.cx} 200) translate(${c.face.cx},62) scale(1.5)">${PARTICLE[c.element](c)}</g>`).join("")}</g>`;
  }
}

// ---------- Daily Spin mascots ----------
// "happy" is the Rewards page spin art (not a Pack Pass emote): a calm, cheerful loop themed per element.
function happySignature(c) {
  const cx = c.face.cx;
  switch (c.element) {
    case "grass": // leaves and petals drift up while Mossbit sways
      return { body: "sway", back: burst(c, { n: 5, ox: cx, oy: 120, dist: 96, cls: "twinkle", size: 0.7, delayStep: 0.48, shape: () => sparkle(c.colors.accent) }),
        front: rise(c, { n: 4, xs: [cx - 78, cx + 74, cx - 58, cx + 56], y0: 214, h: 150, size: 1.2 }) };
    case "fire": // head flares, embers rise
      return { body: "hop", back: `<g class="flare" style="transform-origin:${cx}px 110px"><g transform="translate(${cx},70) scale(2.6)">${PARTICLE.fire(c)}</g></g>`,
        front: rise(c, { n: 5, xs: [cx - 70, cx + 66, cx - 52, cx + 50], y0: 200, h: 170, size: 0.9 }) };
    case "ice": // frost ring turns, snowflakes fall
      return { body: "sway", back: `<g class="frost"><circle cx="${cx}" cy="140" r="96" fill="none" stroke="${c.colors.accent}" stroke-width="3" stroke-dasharray="4 10"/></g>`,
        front: rise(c, { n: 5, xs: [cx - 80, cx + 76, cx - 40, cx + 42, cx + 4], y0: -14, h: 260, size: 0.9, cls: "rain" }) };
    case "gold": // coins pop up and glints twinkle
      return { body: "hop", back: burst(c, { n: 5, ox: cx, oy: 120, dist: 100, cls: "twinkle", size: 0.9, delayStep: 0.48, shape: () => sparkle(c.colors.pop) }) +
        burst(c, { n: 6, ox: cx, oy: 212, dist: 160, spread: 130, start: -90, cls: "fly", size: 1.1 }), front: "" };
    case "dragon": // proud wing-flap float with dragon fire puffs
      return { body: "float", back: `<g class="flare" style="transform-origin:${cx}px 130px">${[-1, 1].map((s) => `<g transform="translate(${cx + s * 86},120) rotate(${s * 24}) scale(1.6)">${PARTICLE.dragon(c)}</g>`).join("")}</g>` +
        rise(c, { n: 4, xs: [cx - 76, cx + 74, cx - 50, cx + 50], y0: 196, h: 160, size: 0.85 }), front: "" };
    case "holo": // rainbow halo turns, holo prisms twinkle
      return { body: "float", back: `<defs><linearGradient id="holo-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF6FD8"/><stop offset=".33" stop-color="#FFE07A"/><stop offset=".66" stop-color="#7DF3EA"/><stop offset="1" stop-color="#B98CFF"/></linearGradient></defs>
<g class="halo" style="transform-origin:${cx}px 132px"><circle cx="${cx}" cy="132" r="100" fill="none" stroke="url(#holo-ring)" stroke-width="5" stroke-dasharray="18 10" stroke-linecap="round" opacity=".9"/></g>`,
        front: burst(c, { n: 6, ox: cx, oy: 128, dist: 98, cls: "twinkle", size: 1, delayStep: 0.4 }) };
    default:
      return { body: "hop", back: burst(c, { n: 5, ox: cx, oy: 128, dist: 98, cls: "twinkle", size: 1, delayStep: 0.48 }), front: "" };
  }
}

// fit = { cx, cy, s }: re-centers the character (its measured visible center cx,cy) in the circle and scales it by s.
// Used by the Rewards spin art; Pack Pass emotes pass nothing and are unchanged.
// Centering (Trevor, Dec 18 2026: "make sure that the bitbot is more centered ... check all of them"): characters.mjs
// `center: [dx, dy]` shifts the whole character (body, face, hat and effects) the same way as its starter icon.
const centerFit = (c) => (c.center ? { cx: 128 - c.center[0], cy: 128 - c.center[1], s: 1 } : undefined);
function emoteSvg(c, emote, fit = centerFit(c), freeze = false, hat = false) {
  const still = emote === "still"; // the starter icon's own face, no motion (locked spins)
  const idle = emote.startsWith("idle-"); // Dec 4 2026 idle animations
  const layered = emote === "idle-play" || emote === "idle-hype"; // starter face + expression layers
  const base = baseParts(still ? { ...c, strip: [] } : idle && !layered ? { ...c, strip: [], blinkEyes: (c.strip || []).slice(0, 2) } : c);
  const cx = c.face.cx;
  let back = "", front = "", face = "", bodyCls = "", extraCss = "";
  const glitch = c.element === "crystal";
  const ghost = c.element === "ghost";
  switch (emote) {
    case "hype":
      bodyCls = "jump";
      face = eyes("squint", c) + mouth("open", c, "chomp");
      back = hypeSignature(c) + burst(c, { n: 8, ox: cx, oy: 140, dist: 100, size: 1.6 });
      if (glitch) front = `<g class="rgb">${burst(c, { n: 5, ox: cx, oy: 120, dist: 70, cls: "fly", size: 0.9 })}</g>`;
      break;
    case "love":
      bodyCls = "sway";
      face = eyes("heart", c) + mouth("smile", c) + blush(c);
      front = rise(c, { n: 3, xs: [cx - 62, cx + 60, cx - 10], y0: 120, h: 110, size: 1.25, shape: heartShape(c) });
      back = burst(c, { n: 6, ox: cx, oy: 130, dist: 100, cls: "twinkle", size: 0.8, delayStep: 0.4, shape: () => sparkle(c.colors.accent) });
      break;
    case "lol":
      bodyCls = "shake";
      face = eyes("happy", c) + mouth("open", c, "laugh") +
        [-1, 1].map((s) => `<g transform="translate(${cx + s * (c.face.dx + 12)},${c.face.eyeY + 4})"><g class="tear" style="--tx:${s * 20}px"><path d="M0,-9 C4.5,-1.5 7.5,3 7.5,6 A7.5,7.5 0 0 1 -7.5,6 C-7.5,3 -4.5,-1.5 0,-9 Z" fill="#7FD3FF" stroke="#fff" stroke-width="1.4"/></g></g>`).join("") +
        [-1, 1].map((s) => `<g transform="translate(${cx + s * (c.face.dx + 12)},${c.face.eyeY + 4})"><g class="tear t2" style="--tx:${s * 24}px"><path d="M0,-9 C4.5,-1.5 7.5,3 7.5,6 A7.5,7.5 0 0 1 -7.5,6 C-7.5,3 -4.5,-1.5 0,-9 Z" fill="#7FD3FF" stroke="#fff" stroke-width="1.4"/></g></g>`).join("");
      back = `<g class="quake"><path d="M36,120 l-14,-6 M34,140 h-16 M36,160 l-14,6 M220,120 l14,-6 M222,140 h16 M220,160 l14,6" stroke="${c.colors.accent}" stroke-width="4" stroke-linecap="round"/></g>` +
        burst(c, { n: 4, ox: cx, oy: 70, dist: 40, spread: 140, cls: "pop", size: 0.8 });
      break;
    case "shock":
      bodyCls = "jolt";
      face = eyes("wide", c) + mouth("o", c, "gasp");
      front = `<g class="alert" style="transform-origin:${cx + 52}px 56px"><g transform="translate(${cx + 52},40)"><rect x="-11" y="-14" width="22" height="40" rx="6" fill="${c.colors.rim}" stroke="#fff" stroke-width="2.5"/><rect x="-3" y="-8" width="6" height="18" rx="2" fill="#141820"/><rect x="-3" y="14" width="6" height="6" rx="2" fill="#141820"/></g></g>` +
        [0, 1].map((i) => `<g transform="translate(${cx - c.face.dx - 26 + i * 6},${c.face.eyeY - 18 + i * 14})"><g class="sweat" style="animation-delay:-${i * 0.5}s"><path d="M0,-7 C4,-1 6,2 6,5 A6,6 0 0 1 -6,5 C-6,2 -4,-1 0,-7 Z" fill="#7FD3FF" stroke="#fff" stroke-width="1"/></g></g>`).join("");
      back = burst(c, { n: 7, ox: cx, oy: 150, dist: 104, spread: 160, start: -90, cls: "zing", size: 1.05, delayStep: 0 });
      break;
    case "sad": { // Unlucky: droops under its own rain cloud, one tear rolls down
      bodyCls = "droop";
      face = eyes("sad", c) + mouth("frown", c) +
        `<g transform="translate(${cx + c.face.dx + 4},${c.face.eyeY + 8})"><g class="tear slow" style="--tx:4px"><path d="M0,-9 C4.5,-1.5 7.5,3 7.5,6 A7.5,7.5 0 0 1 -7.5,6 C-7.5,3 -4.5,-1.5 0,-9 Z" fill="#7FD3FF" stroke="#fff" stroke-width="1.4"/></g></g>`;
      const cy0 = Math.max(18, c.face.crownY - 14);
      const drop = () => `<path d="M0,-6 C3,-1 5,2 5,4 A5,5 0 0 1 -5,4 C-5,2 -3,-1 0,-6 Z" fill="#7FD3FF"/>`;
      front = `<g class="cloud" style="transform-origin:${cx}px ${cy0}px"><g transform="translate(${cx},${cy0})">
<ellipse cx="0" cy="4" rx="40" ry="14" fill="#5d6678"/><circle cx="-18" cy="-2" r="15" fill="#6f7a8e"/><circle cx="6" cy="-8" r="19" fill="#7c879b"/><circle cx="26" cy="0" r="12" fill="#6f7a8e"/>
<ellipse cx="0" cy="8" rx="38" ry="9" fill="#525a6b"/></g></g>` +
        rise(c, { n: 4, xs: [cx - 26, cx - 6, cx + 14, cx + 30], y0: cy0 + 14, h: 70, size: 1, cls: "drip", shape: drop });
      break;
    }
    case "cool": { // Cool: shades with a glint, nodding along, a few sparkles
      bodyCls = "nod";
      face = eyes("shades", c) + mouth("smirk", c);
      back = burst(c, { n: 5, ox: cx, oy: 128, dist: 100, cls: "twinkle", size: 0.9, delayStep: 0.48, shape: () => sparkle(c.colors.accent) });
      break;
    }
    case "think": { // Hmm: head tilt, eyes drift, thought bubble of dots
      bodyCls = "tilt";
      face = eyes("side", c) + mouth("flat", c);
      const bx = Math.min(214, cx + 62), by = Math.max(40, c.face.crownY + 8);
      front = `<g transform="translate(${bx},${by})"><circle cx="-30" cy="34" r="5" fill="#fff" class="bub b0"/><circle cx="-18" cy="20" r="8" fill="#fff" class="bub b1"/>
<g class="bub b2"><ellipse cx="6" cy="-4" rx="30" ry="20" fill="#fff"/>${[-12, 0, 12].map((x, i) => `<circle cx="${6 + x}" cy="-4" r="4" fill="#141820" class="dot d${i}"/>`).join("")}</g></g>`;
      break;
    }
    // ---- Winter season (Dec 5 2026). Body never moves (Latch cutouts are never CSS-animated); face, props and snow do. ----
    case "snowball": {
      face = eyes("wink", c) + mouth("smirk", c);
      const sx = Math.min(206, cx + 66), sy = 64;
      back = rise(c, { n: 5, xs: [cx - 84, cx + 80, cx - 44, cx + 46, cx + 4], y0: -14, h: 260, size: 0.8, cls: "rain", shape: snowflake });
      // A small snow pile with a ready snowball stays put, so the still frame reads as Snowball too.
      front = `<g transform="translate(${cx + 62},214)"><ellipse rx="26" ry="9" fill="#EAF7FF"/><ellipse cx="-6" cy="-3" rx="14" ry="6" fill="#fff"/><g transform="translate(6,-12) scale(.8)">${snowballShape()}</g></g>` +
        `<g class="sb-arc"><g transform="translate(-58,190)">${snowballShape()}</g></g>` +
        `<g transform="translate(${sx},${sy})"><g class="sb-poof">${[0, 60, 120, 180, 240, 300].map((a) => { const r = (a * Math.PI) / 180; return `<circle cx="${(Math.cos(r) * 15).toFixed(1)}" cy="${(Math.sin(r) * 15).toFixed(1)}" r="9" fill="#F4FBFF"/>`; }).join("")}<circle r="14" fill="#fff"/></g>` +
        burst(c, { n: 7, ox: 0, oy: 0, dist: 44, cls: "sb-chip", size: 0.55, delayStep: 0, shape: snowflake }) + `</g>`;
      extraCss = WINTER_CSS;
      break;
    }
    case "cozy": {
      face = eyes("content", c) + mouth("smile", c) + blush(c);
      back = `<circle class="glowp" cx="${cx}" cy="140" r="92" fill="#FFB65C" opacity=".14"/>` +
        rise(c, { n: 6, xs: [cx - 86, cx + 82, cx - 52, cx + 52, cx - 16, cx + 20], y0: -14, h: 260, size: 0.9, cls: "drift", shape: snowflake });
      front = beanie(c);
      extraCss = WINTER_CSS;
      break;
    }
    case "brr": {
      face = `<g class="chatter">${eyes("wide", c)}${mouth("teeth", c)}</g>`;
      const my = c.face.mouthY + 6;
      back = `<g class="frost"><circle cx="${cx}" cy="140" r="96" fill="none" stroke="#BFEFFF" stroke-width="3" stroke-dasharray="4 10"/></g>` +
        rise(c, { n: 6, xs: [cx - 84, cx + 80, cx - 48, cx + 50, cx - 10, cx + 26], y0: -14, h: 260, size: 0.85, cls: "rain", shape: snowflake });
      front = [0, 1].map((i) => `<g transform="translate(${cx + 30},${my})"><g class="breath" style="animation-delay:-${(i * LOOP / 2).toFixed(2)}s"><circle r="7" fill="#EAF7FF" opacity=".9"/><circle cx="9" cy="-4" r="9" fill="#EAF7FF" opacity=".85"/><circle cx="20" cy="-2" r="7" fill="#EAF7FF" opacity=".75"/></g></g>`).join("") +
        icicles();
      extraCss = WINTER_CSS;
      break;
    }
    case "still":
      break;
    // ---- Idle animations (Dec 4 2026, Trevor: "idle animations for each BitBot, choose between 3"). ----
    // Calm loops that keep the BitBot's own face. Raster Latches don't blink (no separate eye marks).
    // Playful (Trevor Dec 4: "more movement and facial expression"): looks around, giggles, winks.
    // Faces are layers that take turns (f0 = its own face, which blinks). 6s loop.
    case "idle-play": {
      bodyCls = "iplay";
      const own = c.raster ? "" : `<g class="blink" style="transform-origin:${cx}px ${c.face.eyeY}px">${base.face}</g>`;
      const alt = (inner) => patch(c, true) + inner;
      face = `<g class="fl p0">${own}</g>` +
        `<g class="fl p1">${alt(eyes("side", c) + mouth("smile", c))}</g>` +
        `<g class="fl p2">${alt(eyes("happy", c) + mouth("open", c) + blush(c))}</g>` +
        `<g class="fl p3">${alt(eyes("wink", c) + mouth("smirk", c))}</g>`;
      back = `<g class="pfx">${burst(c, { n: 4, ox: cx, oy: 120, dist: 96, cls: "twinkle", size: 0.8, delayStep: 0.6, shape: () => sparkle(c.colors.accent) })}</g>`;
      extraCss = IDLE_CSS;
      break;
    }
    // Hyped: gets pumped (>< eyes, open grin, three jumps with an element burst), then shades on and a cool nod.
    case "idle-hype": {
      bodyCls = "ihype";
      const own = c.raster ? "" : `<g class="blink" style="transform-origin:${cx}px ${c.face.eyeY}px">${base.face}</g>`;
      const alt = (inner) => patch(c, true) + inner;
      face = `<g class="fl h0">${own}</g>` +
        `<g class="fl h1">${alt(eyes("squint", c) + mouth("open", c))}</g>` +
        `<g class="fl h2">${alt(eyes("shades", c) + mouth("smirk", c))}</g>`;
      back = `<g class="hfx">${hypeSignature(c)}${burst(c, { n: 6, ox: cx, oy: 140, dist: 100, size: 1.3 })}</g>`;
      extraCss = IDLE_CSS;
      break;
    }
    case "idle-aura": { // floats while its element orbits around it and a glow pulses under its feet (no backdrop circle)
      bodyCls = "ifloat";
      const orbit = (i, back) => `<g transform="translate(${cx},150)"><g class="ox" style="animation-delay:-${(i * IDLE / 3).toFixed(2)}s"><g class="oy${back ? " ob" : ""}" style="animation-delay:-${(i * IDLE / 3).toFixed(2)}s"><g transform="scale(.95)">${PARTICLE[c.element](c)}</g></g></g></g>`;
      back = `<ellipse class="glowp" cx="${cx}" cy="224" rx="52" ry="8" fill="${c.colors.rim}"/>` + [0, 1, 2].map((i) => orbit(i, true)).join("");
      front = [0, 1, 2].map((i) => orbit(i, false)).join("") +
        burst(c, { n: 3, ox: cx, oy: 130, dist: 92, cls: "twinkle", size: 0.6, delayStep: 0.9, shape: () => sparkle(c.colors.pop) });
      extraCss = IDLE_CSS;
      break;
    }
    case "happy": {
      const h = happySignature(c);
      bodyCls = h.body;
      const excited = ["fire", "gold", "dragon"].includes(c.element);
      face = eyes("happy", c) + (excited ? mouth("open", c, "chomp") : mouth("smile", c)) + blush(c);
      back = h.back;
      front = h.front;
      extraCss = `.hop{animation:hop ${LOOP}s cubic-bezier(.3,0,.3,1) infinite}
@keyframes hop{0%,50%,100%{transform:translateY(0) scale(1,1)}12%{transform:translateY(3px) scale(1.04,.95)}26%{transform:translateY(-12px) scale(.98,1.03)}40%{transform:translateY(0) scale(1.03,.97)}}`;
      break;
    }
    case "legend": {
      bodyCls = "float";
      const cyw = c.face.crownY;
      face = eyes("star", c) + mouth("open", c, "chomp");
      back = `<g class="halo" style="transform-origin:${cx}px 130px"><circle cx="${cx}" cy="130" r="98" fill="none" stroke="#FFC94D" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round"/></g>
<circle class="aura" cx="${cx}" cy="140" r="78" fill="#FFC94D" opacity=".18"/>` +
        burst(c, { n: 6, ox: cx, oy: 130, dist: 104, cls: "twinkle", size: 1, delayStep: 0.4, shape: () => sparkle("#FFF1B8") });
      front = `<g class="crown" style="transform-origin:${cx}px ${cyw + 14}px"><g transform="translate(${cx},${cyw}) rotate(-8)">
<path d="M-24,14 L-28,-8 L-12,3 L0,-14 L12,3 L28,-8 L24,14 Z" fill="#FFC94D" stroke="#5a3a00" stroke-width="2.4" stroke-linejoin="round"/>
<path d="M-24,14 H24 V19 H-24 Z" fill="#E09A1A" stroke="#5a3a00" stroke-width="2"/>
<circle cy="-12" r="3.6" fill="#FF4D8D" stroke="#5a3a00" stroke-width="1.2"/><circle cx="-27" cy="-7" r="3" fill="#7DF3EA" stroke="#5a3a00" stroke-width="1"/><circle cx="27" cy="-7" r="3" fill="#7DF3EA" stroke="#5a3a00" stroke-width="1"/>
<path d="M-16,2 L-10,8" stroke="#FFF1B8" stroke-width="2.5" stroke-linecap="round"/></g></g>` +
        rise(c, { n: 4, xs: [cx - 80, cx + 78, cx - 40, cx + 44], y0: -10, h: 230, size: 1.1, cls: "rain", shape: () => PARTICLE.gold({ colors: { rim: "#FFC94D", deep: "#9A6A10" } }) });
      break;
    }
  }
  const css = `
.body{transform-origin:128px 226px}
.jump{animation:jump ${LOOP}s cubic-bezier(.3,0,.3,1) infinite}
@keyframes jump{0%,100%{transform:translateY(0) scale(1,1)}8%{transform:translateY(4px) scale(1.06,.92)}22%{transform:translateY(-22px) scale(.96,1.05)}36%{transform:translateY(0) scale(1.05,.94)}44%{transform:translateY(0) scale(1)}52%{transform:translateY(3px) scale(1.05,.93)}64%{transform:translateY(-16px) scale(.97,1.04)}76%{transform:translateY(0) scale(1.04,.95)}84%{transform:translateY(0) scale(1)}}
.sway{animation:sway ${LOOP}s ease-in-out infinite}
@keyframes sway{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(4deg)}}
.shake{animation:shake ${LOOP / 8}s linear infinite}
@keyframes shake{0%,100%{transform:translate(0,0) rotate(0)}25%{transform:translate(-3px,-2px) rotate(-3deg)}50%{transform:translate(0,-4px) rotate(0)}75%{transform:translate(3px,-2px) rotate(3deg)}}
.jolt{animation:jolt ${LOOP}s cubic-bezier(.2,.9,.3,1) infinite}
@keyframes jolt{0%{transform:translateY(0) scale(1)}6%{transform:translateY(-18px) scale(.94,1.08)}12%{transform:translateY(-14px) scale(1.02,.98)}14%,18%,22%{transform:translate(-2px,-14px)}16%,20%{transform:translate(2px,-14px)}70%{transform:translateY(-14px)}84%,100%{transform:translateY(0)}}
.chomp{animation:chomp ${LOOP / 4}s ease-in-out infinite}
@keyframes chomp{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.6)}}
.laugh{animation:chomp ${LOOP / 8}s ease-in-out infinite}
.gasp{animation:gasp ${LOOP}s ease-out infinite}
@keyframes gasp{0%{transform:scale(.4)}10%,70%{transform:scale(1.25)}84%,100%{transform:scale(1)}}
.pupil{animation:pupil ${LOOP}s steps(1) infinite}
@keyframes pupil{0%,8%{r:3.6px}9%,70%{r:2px}71%,100%{r:3.6px}}
.beat{animation:beat ${LOOP / 3}s ease-in-out infinite}
@keyframes beat{0%,100%{transform:scale(1)}15%{transform:scale(1.28)}30%{transform:scale(.96)}45%{transform:scale(1.14)}}
.blush{animation:blush ${LOOP}s ease-in-out infinite}
@keyframes blush{0%,100%{opacity:.5}50%{opacity:.95}}
.fly{animation:fly ${LOOP}s ease-out infinite;opacity:0}
@keyframes fly{0%{transform:translate(0,0) rotate(0) scale(.3);opacity:0}12%{opacity:1}70%{opacity:1}100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(1);opacity:0}}
.zing{animation:zing ${LOOP}s cubic-bezier(.15,.8,.3,1) infinite;opacity:0}
@keyframes zing{0%,4%{transform:translate(0,0) scale(.2);opacity:0}8%{opacity:1}40%{transform:translate(var(--dx),var(--dy)) scale(1);opacity:1}60%,100%{transform:translate(var(--dx),var(--dy)) scale(1);opacity:0}}
.pop{animation:popk ${LOOP / 2}s ease-out infinite;opacity:0}
@keyframes popk{0%{transform:translate(0,0) scale(.2);opacity:0}20%{opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(1);opacity:0}}
.twinkle{animation:twinkle ${LOOP}s ease-in-out infinite}
@keyframes twinkle{0%,100%{transform:translate(var(--dx),var(--dy)) scale(0);opacity:0}30%{transform:translate(var(--dx),var(--dy)) scale(1) rotate(45deg);opacity:1}60%{transform:translate(var(--dx),var(--dy)) scale(0) rotate(90deg);opacity:0}}
.still{transform:translate(var(--dx),var(--dy))}
.rise{animation:rise ${LOOP}s ease-out infinite;opacity:0}
@keyframes rise{0%{transform:translate(0,0) scale(.3);opacity:0}15%{opacity:1;transform:translate(calc(var(--sway) * -1),calc(var(--h) * .2)) scale(1)}50%{transform:translate(var(--sway),calc(var(--h) * .55)) scale(1.05)}80%{opacity:1}100%{transform:translate(0,var(--h)) scale(.8);opacity:0}}
.tear{animation:tear ${LOOP / 2}s ease-in infinite;opacity:0}
.tear.t2{animation-delay:-${LOOP / 4}s}
@keyframes tear{0%{transform:translate(0,0) scale(.4);opacity:0}15%{opacity:1}100%{transform:translate(var(--tx),34px) scale(1.1);opacity:0}}
.sweat{animation:sweat ${LOOP}s ease-in infinite}
@keyframes sweat{0%,10%{transform:translateY(0);opacity:0}20%{opacity:1}80%{transform:translateY(16px);opacity:1}100%{transform:translateY(22px);opacity:0}}
.alert{animation:alert ${LOOP}s cubic-bezier(.2,1.6,.4,1) infinite}
@keyframes alert{0%,4%{transform:scale(0) rotate(-20deg)}14%{transform:scale(1.2) rotate(8deg)}22%,70%{transform:scale(1) rotate(0)}78%{transform:scale(1.1)}90%,100%{transform:scale(0)}}
.quake{animation:quake ${LOOP / 4}s steps(2) infinite}
@keyframes quake{0%{opacity:1}50%{opacity:.25}}
.flash{animation:flash ${LOOP}s steps(1) infinite;opacity:0}
@keyframes flash{0%,18%{opacity:0}20%,24%{opacity:1}26%,62%{opacity:0}64%,66%{opacity:1}68%,100%{opacity:0}}
.strike{animation:strike ${LOOP}s steps(1) infinite;opacity:0}
.strike.s2{animation-delay:-${(LOOP * 0.45).toFixed(2)}s}
@keyframes strike{0%,18%{opacity:0}20%,30%{opacity:1}32%,100%{opacity:0}}
.flare{animation:flare ${LOOP / 2}s ease-in-out infinite}
@keyframes flare{0%,100%{transform:scale(.85,.8);opacity:.75}50%{transform:scale(1.1,1.25);opacity:1}}
.ring{animation:ring ${LOOP / 2}s ease-out infinite;transform-origin:${cx}px 222px;opacity:0}
.ring.r2{animation-delay:-${LOOP / 4}s}
@keyframes ring{0%{transform:scale(.4);opacity:1}100%{transform:scale(2.2);opacity:0}}
.spin{animation:spin ${LOOP * 2}s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.frost{animation:frost ${LOOP}s linear infinite;transform-origin:${cx}px 140px}
@keyframes frost{0%{transform:rotate(0) scale(.96);opacity:.5}50%{transform:rotate(30deg) scale(1.04);opacity:1}100%{transform:rotate(60deg) scale(.96);opacity:.5}}
.gust{animation:gust ${LOOP / 2}s linear infinite}
@keyframes gust{0%{transform:translateX(-30px);opacity:0}30%{opacity:1}100%{transform:translateX(30px);opacity:0}}
.fan{animation:fan ${LOOP / 2}s ease-in-out infinite}
@keyframes fan{0%,100%{transform:scale(.9);opacity:.7}50%{transform:scale(1.08);opacity:1}}
.rgb{animation:rgb ${LOOP / 3}s steps(1) infinite}
@keyframes rgb{0%{transform:translate(0,0)}30%{transform:translate(-3px,1px)}60%{transform:translate(3px,-1px)}}
.glitch .body{animation-name:jump}
.gl-r,.gl-c{mix-blend-mode:screen;opacity:0;animation:glc ${LOOP / 2}s steps(1) infinite}
.gl-c{animation-delay:-${LOOP / 5}s}
@keyframes glc{0%,60%{opacity:0;transform:translate(0,0)}62%{opacity:.7;transform:translate(-6px,0)}68%{opacity:.7;transform:translate(5px,2px)}74%,100%{opacity:0}}
.ghost-a{animation:ghosta ${LOOP}s ease-in-out infinite}
@keyframes ghosta{0%,100%{opacity:1}40%{opacity:.35}60%{opacity:1}}
.echo{opacity:0;animation:echo ${LOOP}s ease-out infinite}
.echo.e2{animation-delay:-${LOOP / 3}s}
@keyframes echo{0%{opacity:.45;transform:translate(0,0)}100%{opacity:0;transform:translate(0,-30px) scale(1.1)}}
.float{animation:float ${LOOP}s ease-in-out infinite}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
.crown{animation:crownb ${LOOP}s ease-in-out infinite}
@keyframes crownb{0%,100%{transform:translateY(0) rotate(0)}25%{transform:translateY(-12px) rotate(-4deg)}50%{transform:translateY(-10px) rotate(0)}75%{transform:translateY(-12px) rotate(4deg)}}
.halo{animation:spin ${LOOP * 3}s linear infinite}
.aura{animation:aura ${LOOP}s ease-in-out infinite}
@keyframes aura{0%,100%{opacity:.1}50%{opacity:.26}}
.rain{animation:rain ${LOOP}s linear infinite;opacity:0}
@keyframes rain{0%{transform:translate(0,0) rotate(0);opacity:0}10%{opacity:1}85%{opacity:1}100%{transform:translate(var(--sway),calc(var(--h) * -1)) rotate(360deg);opacity:0}}
.droop{animation:droop ${LOOP}s ease-in-out infinite}
@keyframes droop{0%,100%{transform:translateY(2px) rotate(-2deg) scale(1,.98)}50%{transform:translateY(6px) rotate(2deg) scale(1.02,.95)}}
.tear.slow{animation:tear ${LOOP}s ease-in infinite}
.cloud{animation:cloud ${LOOP}s ease-in-out infinite}
@keyframes cloud{0%,100%{transform:translateX(-4px)}50%{transform:translateX(4px)}}
.drip{animation:drip ${LOOP / 2}s linear infinite;opacity:0}
@keyframes drip{0%{transform:translate(0,0);opacity:0}15%{opacity:1}85%{opacity:1}100%{transform:translate(0,calc(var(--h) * -1));opacity:0}}
.nod{animation:nod ${LOOP / 2}s ease-in-out infinite}
@keyframes nod{0%,100%{transform:translateY(0) rotate(0)}30%{transform:translateY(5px) rotate(3deg)}60%{transform:translateY(0) rotate(-1deg)}}
.shades{animation:shades ${LOOP}s cubic-bezier(.2,1.4,.4,1) infinite}
@keyframes shades{0%{transform:translateY(-40px);opacity:0}12%{transform:translateY(4px);opacity:1}18%,100%{transform:translateY(0);opacity:1}}
.glint{animation:glint ${LOOP}s ease-in-out infinite}
@keyframes glint{0%,30%{transform:translateX(0)}55%,100%{transform:translateX(${70}px)}}
.tilt{animation:tilt ${LOOP}s ease-in-out infinite}
@keyframes tilt{0%,100%{transform:rotate(0)}30%,70%{transform:rotate(-7deg)}}
.look{animation:look ${LOOP}s ease-in-out infinite}
@keyframes look{0%,100%{transform:translate(0,0)}40%{transform:translate(-5px,-1px)}70%{transform:translate(2px,-2px)}}
.bub{animation:bub ${LOOP}s ease-out infinite;opacity:0}
.bub.b1{animation-delay:.12s}.bub.b2{animation-delay:.24s}
@keyframes bub{0%{opacity:0;transform:scale(.4)}12%,88%{opacity:1;transform:scale(1)}100%{opacity:0}}
.dot{animation:dotb ${LOOP / 2}s ease-in-out infinite}
.dot.d1{animation-delay:.15s}.dot.d2{animation-delay:.3s}
@keyframes dotb{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-4px)}}
.bub,.dot,.shades,.glint{transform-box:fill-box;transform-origin:center}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.fly,.zing,.pop,.rise,.tear,.twinkle,.echo,.gl-r,.gl-c,.flash,.strike,.ring,.rain,.drip{opacity:0!important}.bub{opacity:1!important}}
${extraCss}${freeze ? "\n*{animation:none!important}.fly,.zing,.pop,.rise,.tear,.twinkle,.echo,.gl-r,.gl-c,.flash,.strike,.ring,.rain,.drip{opacity:0!important}.bub{opacity:1!important}" : ""}`;
  const patchDefs = c.raster && layered ? patch(c).replace(/<rect[^>]*\/>$/, "") : "";
  const bodyInner = `${base.body}${still || idle ? patchDefs : patch(c)}<g class="face">${face}</g>${hat ? santaHat(c) : ""}`;
  let bodyBlock = `<g class="body ${bodyCls}${ghost ? " ghost-a" : ""}">${bodyInner}</g>`;
  if (glitch && emote === "hype") {
    bodyBlock = `<g class="body ${bodyCls}"><g class="gl-r" style="filter:url(#tint-r)">${bodyInner}</g><g class="gl-c" style="filter:url(#tint-c)">${bodyInner}</g>${bodyInner}</g>`;
  }
  if (ghost && emote === "hype") {
    bodyBlock = `<g class="echo">${base.body}</g><g class="echo e2">${base.body}</g>` + bodyBlock;
  }
  const tints = glitch ? `<filter id="tint-r"><feColorMatrix type="matrix" values="1 0 0 0 .3  0 0 0 0 0  0 0 .6 0 .2  0 0 0 1 0"/></filter><filter id="tint-c"><feColorMatrix type="matrix" values="0 0 0 0 0  0 1 0 0 .3  0 0 1 0 .3  0 0 0 1 0"/></filter>` : "";
  const clip = `<clipPath id="emote-clip"><circle cx="128" cy="128" r="128"/></clipPath>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${c.name} ${(EMOTES.find((e) => e.id === emote) || { name: still ? "" : "Happy" }).name}"><style>${css.replace(/\n+/g, "\n")}</style>
<defs>${base.defs}${clip}${tints}</defs>
<g clip-path="url(#emote-clip)">${base.bg}
${fit ? `<g transform="translate(128 128) scale(${fit.s}) translate(${-fit.cx} ${-fit.cy})">` : ""}${back}
${bodyBlock}
${front}${fit ? "</g>" : ""}
</g></svg>`;
}

import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
mkdirSync(join(OUT, "still"), { recursive: true });
const emoteArg = process.argv.find((a) => a.startsWith("--emotes="));
const onlyEmotes = emoteArg ? emoteArg.slice(9).split(",") : null; // e.g. --emotes=snowball,cozy,brr
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
let n = 0;
for (const c of CHARACTERS) {
  if (only.length && !only.includes(c.id)) continue;
  for (const e of EMOTES) {
    if (onlyEmotes && !onlyEmotes.includes(e.id)) continue;
    if (process.argv.includes("--hats")) break;
    writeFileSync(join(OUT, `${c.id}-${e.id}.svg`), emoteSvg(c, e.id));
    // Still pose (Dec 1 2026): reactions animate once, then rest on this frame (chat pills, tray, Live Pulls).
    writeFileSync(join(OUT, "still", `${c.id}-${e.id}.svg`), emoteSvg(c, e.id, undefined, true));
    n++;
  }
}
// Idle animations (Dec 4 2026) + their still frames (reduced motion, lists).
mkdirSync(IDLE_OUT, { recursive: true });
for (const c of onlyEmotes || process.argv.includes("--hats") ? [] : CHARACTERS) {
  if (only.length && !only.includes(c.id)) continue;
  for (const e of IDLES) writeFileSync(join(IDLE_OUT, `${c.id}-${e.id.slice(5)}.svg`), emoteSvg(c, e.id));
}
// Santa Hat icons (Dec 2026): every BitBot's idles + still pose wearing the hat -> public/site/img/idles/hat/<id>-<style>.svg
// (app/lib/cardbit-levels.ts HAT_ICON_URLS). --hats writes only these.
const hats = process.argv.includes("--hats");
if (hats || !onlyEmotes) {
  mkdirSync(join(IDLE_OUT, "hat"), { recursive: true });
  for (const c of CHARACTERS) {
    if (only.length && !only.includes(c.id)) continue;
    for (const e of IDLES) writeFileSync(join(IDLE_OUT, "hat", `${c.id}-${e.id.slice(5)}.svg`), emoteSvg(c, e.id, undefined, false, true));
    writeFileSync(join(IDLE_OUT, "hat", `${c.id}-still.svg`), emoteSvg(c, "still", undefined, true, true));
  }
}
console.log(`wrote ${n} emotes to ${OUT} and idles to ${IDLE_OUT}`);
}
export { emoteSvg };
