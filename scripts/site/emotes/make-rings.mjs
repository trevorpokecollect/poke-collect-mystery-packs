// Builds the Icon Rings that sit around a collector's icon (Trevor, Dec 5 2026: "customizable icon rings like the
// subscriptions. Free ones and then animated ones for subscribers").
//   node scripts/site/emotes/make-rings.mjs
// Writes public/site/img/pass/rings/<id>.svg and <id>-sm.svg. Same box as the Pack Pass frames
// (make-frames.mjs): 256x256, transparent center, the icon shows through a circle at (128,120) radius 86, so the
// frame CSS in public/site/js/cardbit-site-pass.js places rings and frames the same way.
// Free rings are still. Pack Pass rings move (CSS animation inside the SVG; still under prefers-reduced-motion).
// The -sm versions (icons under 48px: chat, header, leaderboard rows) use a bolder band and fewer details.
// Ids and who may use them: app/site/play/pass-rings.ts.
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "public/site/img/pass/rings";
const cx = 128, cy = 120, r = 86;
const RM = "@media (prefers-reduced-motion:reduce){*{animation:none!important}}";
const NAVY = "#17213B";

const svg = (id, label, body, style = "", defs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${label}">` +
  (style ? `<style>${style}${RM}</style>` : "") + (defs ? `<defs>${defs}</defs>` : "") + body + "</svg>\n";
const circle = (rr, stroke, w, extra = "") => `<circle cx="${cx}" cy="${cy}" r="${rr}" fill="none" stroke="${stroke}" stroke-width="${w}"${extra ? " " + extra : ""}/>`;
const glow = (id, sd = 3) => `<filter id="${id}" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="${sd}"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const at = (deg, rr) => [cx + rr * Math.cos((deg * Math.PI) / 180), cy + rr * Math.sin((deg * Math.PI) / 180)];
const f = (n) => Number(n.toFixed(2));
// Band: the ring itself, with a dark edge on both sides so it reads on any page and icon color.
const band = (w) => ({ mid: r + w / 2 + 1, w });
function base(color, small, extra = "") {
  const { mid, w } = band(small ? 15 : 10);
  return circle(mid + w / 2 + 1, NAVY, 2.4) + circle(mid, color, w, extra) + circle(r + 0.6, NAVY, 2.4);
}
const star = (x, y, rr, fill, cls = "") => `<polygon${cls ? ` class="${cls}"` : ""} points="${f(x)},${f(y - rr)} ${f(x + rr * 0.26)},${f(y - rr * 0.26)} ${f(x + rr)},${f(y)} ${f(x + rr * 0.26)},${f(y + rr * 0.26)} ${f(x)},${f(y + rr)} ${f(x - rr * 0.26)},${f(y + rr * 0.26)} ${f(x - rr)},${f(y)} ${f(x - rr * 0.26)},${f(y - rr * 0.26)}" fill="${fill}"/>`;
const SPIN = `transform-origin:${cx}px ${cy}px`;

/* ---------- Free rings (still) ---------- */
const solid = (id, label, color, accent) => (small) => {
  const { mid, w } = band(small ? 15 : 10);
  const ticks = small ? "" : [0, 90, 180, 270].map((d) => { const [x, y] = at(d - 90, mid); return `<circle cx="${f(x)}" cy="${f(y)}" r="3.2" fill="${accent}" stroke="${NAVY}" stroke-width="1.4"/>`; }).join("");
  return svg(id, label, base(color, small) + circle(mid - w / 2 + 2.2, accent, 1.6, 'opacity=".55"') + ticks);
};
const FREE = {
  cobalt: { name: "Cobalt", make: solid("cobalt", "Cobalt ring", "#4057F5", "#FAF8F3") },
  apricot: { name: "Apricot", make: solid("apricot", "Apricot ring", "#FFB65C", "#FAF8F3") },
  latch: { name: "Latch Cyan", make: solid("latch", "Latch Cyan ring", "#2EE6F0", "#FAF8F3") },
  mint: { name: "Mint", make: solid("mint", "Mint ring", "#4BE07A", "#FAF8F3") },
  rose: { name: "Rose", make: solid("rose", "Rose ring", "#FF6FB5", "#FAF8F3") },
  violet: { name: "Violet", make: solid("violet", "Violet ring", "#9B6BFF", "#FAF8F3") },
  duo: {
    name: "Duo",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const C = 2 * Math.PI * mid;
      return svg("duo", "Duo ring", circle(mid + w / 2 + 1, NAVY, 2.4) + circle(mid, "#4057F5", w) +
        circle(mid, "#FFB65C", w, `stroke-dasharray="${f(C / 2)} ${f(C / 2)}" transform="rotate(-45 ${cx} ${cy})"`) + circle(r + 0.6, NAVY, 2.4));
    },
  },
  pixel: {
    name: "Pixel",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const n = small ? 24 : 36;
      const C = 2 * Math.PI * mid;
      return svg("pixel", "Pixel ring", circle(mid, NAVY, w + 4) +
        circle(mid, "#2EE6F0", w, `stroke-dasharray="${f((C / n) * 0.62)} ${f((C / n) * 0.38)}"`) +
        circle(mid, "#4057F5", w, `stroke-dasharray="${f((C / n) * 0.62)} ${f((C / n) * 1.38)}"`));
    },
  },
};

/* ---------- Pack Pass rings (animated) ---------- */
const PASS = {
  // Plus and up
  pulse: {
    name: "Pulse",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      return svg("pulse", "Pulse ring",
        circle(mid, "#2EE6F0", w + 10, 'class="halo" filter="url(#pu-g)"') + base("url(#pu-a)", small) +
        (small ? "" : circle(mid + w / 2 + 9, "#7DF3EA", 2, 'class="wave" opacity="0"')),
        `.halo{animation:halo 2.2s ease-in-out infinite;opacity:.25}.wave{animation:wave 2.2s ease-out infinite;${SPIN}}
@keyframes halo{0%,100%{opacity:.18}50%{opacity:.7}}@keyframes wave{0%{opacity:.8;transform:scale(.94)}100%{opacity:0;transform:scale(1.12)}}`,
        `<linearGradient id="pu-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2EE6F0"/><stop offset="1" stop-color="#4057F5"/></linearGradient>${glow("pu-g", 4)}`);
    },
  },
  orbit: {
    name: "Orbit",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const [x1, y1] = at(-90, mid), [x2, y2] = at(90, mid);
      const dot = (x, y, c) => `<circle cx="${f(x)}" cy="${f(y)}" r="${small ? 9 : 7}" fill="${c}" stroke="${NAVY}" stroke-width="2" filter="url(#or-g)"/>`;
      return svg("orbit", "Orbit ring",
        base("#4057F5", small) + circle(mid, "#7DF3EA", 1.6, `stroke-dasharray="2 7" opacity=".6"`) +
        `<g class="o1">${dot(x1, y1, "#FFB65C")}</g><g class="o2">${dot(x2, y2, "#2EE6F0")}</g>`,
        `.o1{animation:spin 5s linear infinite;${SPIN}}.o2{animation:spin 7.5s linear infinite reverse;${SPIN}}@keyframes spin{to{transform:rotate(360deg)}}`,
        glow("or-g", 2.5));
    },
  },
  aurora: {
    name: "Aurora",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      return svg("aurora", "Aurora ring",
        circle(mid, "#4BE07A", w + 8, 'opacity=".22" filter="url(#au-g)"') + circle(mid + w / 2 + 1, NAVY, 2.4) +
        `<g class="sp">${circle(mid, "url(#au-a)", w)}</g>` + circle(r + 0.6, NAVY, 2.4),
        `.sp{animation:spin 6s linear infinite;${SPIN}}@keyframes spin{to{transform:rotate(360deg)}}`,
        `<linearGradient id="au-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4BE07A"/><stop offset=".5" stop-color="#2EE6F0"/><stop offset="1" stop-color="#9B6BFF"/></linearGradient>${glow("au-g", 4)}`);
    },
  },
  // Pro and up
  prism: {
    name: "Prism",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const C = 2 * Math.PI * mid;
      return svg("prism", "Prism ring",
        circle(mid + w / 2 + 1, NAVY, 2.4) + `<g class="sp">${circle(mid, "url(#pr-a)", w)}</g>` +
        `<g class="sh">${circle(mid, "#FFFFFF", w - 2, `stroke-dasharray="${f(C * 0.06)} ${f(C * 0.94)}" opacity=".85"`)}</g>` + circle(r + 0.6, NAVY, 2.4),
        `.sp{animation:spin 4s linear infinite;${SPIN}}.sh{animation:spin 2.6s linear infinite;${SPIN}}@keyframes spin{to{transform:rotate(360deg)}}`,
        `<linearGradient id="pr-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7DF3EA"/><stop offset=".33" stop-color="#B98CFF"/><stop offset=".66" stop-color="#FF6FD8"/><stop offset="1" stop-color="#FFE07A"/></linearGradient>`);
    },
  },
  circuit: {
    name: "Circuit",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const C = 2 * Math.PI * mid;
      const nodes = small ? "" : [20, 110, 200, 290].map((d, i) => { const [x, y] = at(d, mid + w / 2 + 7); return `<rect class="nd n${i}" x="${f(x - 4)}" y="${f(y - 4)}" width="8" height="8" rx="2" fill="#2EE6F0" stroke="${NAVY}" stroke-width="1.6"/>`; }).join("");
      return svg("circuit", "Circuit ring",
        base("#155463", small) + circle(mid, "#2EE6F0", small ? 5 : 3.2, `class="flow" stroke-dasharray="${f(C / 16)} ${f(C / 32)}" stroke-linecap="round" filter="url(#ci-g)"`) + nodes,
        `.flow{animation:flow 1.6s linear infinite}.nd{animation:blink 1.6s steps(1) infinite}.n1{animation-delay:-.4s}.n2{animation-delay:-.8s}.n3{animation-delay:-1.2s}
@keyframes flow{to{stroke-dashoffset:-${f((C / 16 + C / 32))}}}@keyframes blink{0%,100%{opacity:1}50%{opacity:.25}}`,
        glow("ci-g", 2));
    },
  },
  ember: {
    name: "Ember",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const flames = Array.from({ length: small ? 8 : 12 }, (_, i) => {
        const d = (360 / (small ? 8 : 12)) * i - 90;
        const [x, y] = at(d, mid + w / 2);
        const h = small ? 13 : 15 + (i % 3) * 4;
        return `<g transform="translate(${f(x)},${f(y)}) rotate(${f(d + 90)})"><path class="fl l${i % 3}" d="M-6,0 Q-7,-${f(h * 0.55)} 0,-${h} Q7,-${f(h * 0.55)} 6,0 Z" fill="url(#em-f)"/></g>`;
      }).join("");
      return svg("ember", "Ember ring",
        flames + base("url(#em-a)", small),
        `.fl{animation:fl .9s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 100%}.l1{animation-delay:-.3s}.l2{animation-delay:-.6s}
@keyframes fl{0%{transform:scaleY(.65) scaleX(.9);opacity:.75}100%{transform:scaleY(1.1);opacity:1}}`,
        `<linearGradient id="em-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE07A"/><stop offset=".5" stop-color="#FF8A3D"/><stop offset="1" stop-color="#E5482E"/></linearGradient>` +
        `<linearGradient id="em-f" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF5A2E"/><stop offset=".6" stop-color="#FFB23D"/><stop offset="1" stop-color="#FFE9A8"/></linearGradient>`);
    },
  },
  // Ultimate only
  nova: {
    name: "Nova",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const rays = Array.from({ length: 16 }, (_, i) => {
        const d = 22.5 * i;
        const [x1, y1] = at(d, mid + w / 2 + 3), [x2, y2] = at(d, mid + w / 2 + (i % 2 ? 11 : 18));
        return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#FFD86B" stroke-width="${i % 2 ? 2 : 3}" stroke-linecap="round"/>`;
      }).join("");
      const stars = small ? "" : [[-52, 1], [38, 2], [160, 3], [235, 1]].map(([d, k]) => { const [x, y] = at(d, mid + w / 2 + 24); return star(x, y, 7, "#FFF4C9", `tw t${k}`); }).join("");
      return svg("nova", "Nova ring",
        circle(mid, "#FFC94D", w + 10, 'class="halo" filter="url(#no-g)"') + `<g class="rays">${rays}</g>` + base("url(#no-a)", small) +
        `<g class="sh">${circle(mid, "#FFFFFF", w - 3, `stroke-dasharray="14 ${f(2 * Math.PI * mid - 14)}" opacity=".9"`)}</g>` + stars,
        `.rays{animation:spin 12s linear infinite;${SPIN}}.sh{animation:spin 3s linear infinite;${SPIN}}.halo{animation:halo 2.4s ease-in-out infinite;opacity:.3}
.tw{animation:tw 2.4s ease-in-out infinite;transform-box:fill-box;transform-origin:center}.t2{animation-delay:-.8s}.t3{animation-delay:-1.6s}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes halo{0%,100%{opacity:.2}50%{opacity:.6}}@keyframes tw{0%,100%{transform:scale(.4);opacity:.3}50%{transform:scale(1) rotate(45deg);opacity:1}}`,
        `<linearGradient id="no-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF1B8"/><stop offset=".45" stop-color="#FFC94D"/><stop offset="1" stop-color="#C98A1E"/></linearGradient>${glow("no-g", 4)}`);
    },
  },
  galaxy: {
    name: "Galaxy",
    make: (small) => {
      const { mid, w } = band(small ? 15 : 10);
      const dust = Array.from({ length: small ? 10 : 22 }, (_, i) => {
        const d = (360 / (small ? 10 : 22)) * i + (i % 2) * 7;
        const [x, y] = at(d, mid + (i % 3 - 1) * (w * 0.28));
        return `<circle cx="${f(x)}" cy="${f(y)}" r="${i % 4 ? 1.3 : 2.2}" fill="#FFFFFF" opacity="${i % 3 ? 0.9 : 0.55}"/>`;
      }).join("");
      const [cx1, cy1] = at(-90, mid + w / 2 + 9);
      return svg("galaxy", "Galaxy ring",
        circle(mid, "#9B6BFF", w + 10, 'opacity=".3" filter="url(#ga-g)"') + base("url(#ga-a)", small) + `<g class="dust">${dust}</g>` +
        (small ? "" : `<g class="comet"><path d="M${f(cx1 - 26)},${f(cy1 - 3)} Q${f(cx1 - 10)},${f(cy1 - 1)} ${f(cx1)},${f(cy1)} Q${f(cx1 - 10)},${f(cy1 + 3)} ${f(cx1 - 26)},${f(cy1 + 3)} Z" fill="url(#ga-t)"/>${star(cx1, cy1, 6, "#FFFFFF")}</g>`),
        `.dust{animation:spin 18s linear infinite;${SPIN}}.comet{animation:spin 4.5s linear infinite;${SPIN}}@keyframes spin{to{transform:rotate(360deg)}}`,
        `<linearGradient id="ga-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A1A6B"/><stop offset=".5" stop-color="#5B2BB5"/><stop offset="1" stop-color="#1B3A8C"/></linearGradient>` +
        `<linearGradient id="ga-t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7DF3EA" stop-opacity="0"/><stop offset="1" stop-color="#E8F8FF"/></linearGradient>${glow("ga-g", 4)}`);
    },
  },
};

/* ---------- Collector Rings (Collector Milestones, Dec 6 2026: $25 / $100 / $250 / $500 / $1,000 paid) ---------- */
// Metal bands with four studs; the higher ones get a moving shine. Ids: collector-<metal>.
const metal = (id, label, stops, stud, opts = {}) => (small) => {
  const { mid, w } = band(small ? 15 : 10);
  const C = 2 * Math.PI * mid;
  const g = `${id}-m`;
  const studs = [0, 90, 180, 270].map((d) => { const [x, y] = at(d - 90, mid); return `<rect x="${f(x - (small ? 6 : 5))}" y="${f(y - (small ? 6 : 5))}" width="${small ? 12 : 10}" height="${small ? 12 : 10}" rx="2" transform="rotate(45 ${f(x)} ${f(y)})" fill="${stud}" stroke="${NAVY}" stroke-width="1.6"/>`; }).join("");
  const shine = opts.shine ? `<g class="sh">${circle(mid, "#FFFFFF", w - 3, `stroke-dasharray="${f(C * 0.05)} ${f(C * 0.95)}" opacity=".8"`)}</g>` : "";
  const halo = opts.halo ? circle(mid, opts.halo, w + 8, `class="halo" opacity=".25" filter="url(#${id}-g)"`) : "";
  const spin = opts.spin ? `<g class="sp">${circle(mid, `url(#${g})`, w)}</g>` : circle(mid, `url(#${g})`, w);
  const style = (opts.shine ? `.sh{animation:spin 3.2s linear infinite;${SPIN}}` : "") + (opts.spin ? `.sp{animation:spin 5s linear infinite;${SPIN}}` : "") +
    (opts.halo ? `.halo{animation:halo 2.4s ease-in-out infinite}@keyframes halo{0%,100%{opacity:.15}50%{opacity:.55}}` : "") + (opts.shine || opts.spin ? "@keyframes spin{to{transform:rotate(360deg)}}" : "");
  const defs = `<linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>` + (opts.halo ? glow(`${id}-g`, 4) : "");
  return svg(id, label, halo + circle(mid + w / 2 + 1, NAVY, 2.4) + spin + circle(r + 0.6, NAVY, 2.4) + shine + (small ? "" : studs), style, defs);
};
const COLLECTOR = {
  "collector-bronze": { name: "Bronze Collector", make: metal("collector-bronze", "Bronze Collector ring", [[0, "#F2B27A"], [0.5, "#B8692F"], [1, "#7A3F17"]], "#F7C99B") },
  "collector-silver": { name: "Silver Collector", make: metal("collector-silver", "Silver Collector ring", [[0, "#FFFFFF"], [0.5, "#B9C3D1"], [1, "#6E7A8C"]], "#EEF2F7") },
  "collector-gold": { name: "Gold Collector", make: metal("collector-gold", "Gold Collector ring", [[0, "#FFF1B8"], [0.45, "#FFC94D"], [1, "#B5791A"]], "#FFF4C9", { shine: true }) },
  "collector-cobalt": { name: "Cobalt Collector", make: metal("collector-cobalt", "Cobalt Collector ring", [[0, "#9FB0FF"], [0.5, "#4057F5"], [1, "#1B2A8C"]], "#2EE6F0", { shine: true, halo: "#4057F5" }) },
  "collector-prism": { name: "Prism Collector", make: metal("collector-prism", "Prism Collector ring", [[0, "#7DF3EA"], [0.33, "#B98CFF"], [0.66, "#FF6FD8"], [1, "#FFE07A"]], "#FFFFFF", { shine: true, spin: true, halo: "#B98CFF" }) },
};

/* ---------- Won rings (Dec 6 2026): worn for one week. Leaderboard #1 / #2-3 / #4-10 and Pull of the Week. ---------- */
const WON = {
  "lb-champion": { name: "Champion", make: metal("lb-champion", "Champion ring", [[0, "#FFF6C2"], [0.4, "#FFD24D"], [0.75, "#FF9F2E"], [1, "#B5641A"]], "#FFFFFF", { shine: true, spin: true, halo: "#FFC94D" }) },
  "lb-podium": { name: "Podium", make: metal("lb-podium", "Podium ring", [[0, "#FFFFFF"], [0.5, "#9FE8F0"], [1, "#4A7A8C"]], "#2EE6F0", { shine: true }) },
  "lb-top10": { name: "Top 10", make: metal("lb-top10", "Top 10 ring", [[0, "#7DF3EA"], [0.5, "#2EB8C7"], [1, "#155463"]], "#FAF8F3") },
  potw: { name: "Pull of the Week", make: metal("potw", "Pull of the Week ring", [[0, "#FF9BD8"], [0.4, "#B98CFF"], [0.8, "#4057F5"], [1, "#2EE6F0"]], "#FFE07A", { shine: true, spin: true, halo: "#FF6FD8" }) },
};

mkdirSync(OUT, { recursive: true });
for (const [id, ring] of Object.entries({ ...FREE, ...PASS, ...COLLECTOR, ...WON })) {
  writeFileSync(`${OUT}/${id}.svg`, ring.make(false));
  writeFileSync(`${OUT}/${id}-sm.svg`, ring.make(true));
}
console.log(`Wrote ${Object.keys(FREE).length + Object.keys(PASS).length + Object.keys(COLLECTOR).length + Object.keys(WON).length} rings to ${OUT}`);
