// Draws the Dec 2026 BitBots (second wave) as starter icons in the exact build of the first wave:
// 256x256 circle, element-tinted radial backdrop + 16px grid, dark screen body with a glowing neon rim,
// white pixel face, white robot hands with rim-colored cuffs, white sneakers with rim-colored soles.
//   node scripts/site/emotes/make-bitbots.mjs
// Writes public/site/assets/cardbit-icon-<id>.svg. Face marks are separate top-level elements so
// make-emotes.mjs can strip them (see `strip` in characters.mjs) and draw emote faces in their place.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "public/site/assets";
const WHITE = "#e7eaef";

const head = (id, rim, bg0, bg1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
<defs><radialGradient id="bg-${id}" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="${bg0}"/><stop offset="1" stop-color="${bg1}"/></radialGradient>
<linearGradient id="face-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b303b"/><stop offset="1" stop-color="#17191f"/></linearGradient>
<filter id="glow-${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<pattern id="grid-${id}" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="${rim}" stroke-opacity=".10" stroke-width="1"/></pattern>
<clipPath id="c-${id}"><circle cx="128" cy="128" r="128"/></clipPath></defs>
<g clip-path="url(#c-${id})"><rect width="256" height="256" fill="url(#bg-${id})"/><rect width="256" height="256" fill="url(#grid-${id})"/>
<ellipse cx="128" cy="226" rx="60" ry="9" fill="#000" opacity=".3"/>
`;
const tail = `</g></svg>\n`;

// Same feet and hands as the first wave.
const feet = (rim, lx = 102, rx = 146, y = 200) =>
  `<rect x="${lx}" y="${y}" width="16" height="14" fill="#2a2e36"/><rect x="${lx - 7}" y="${y + 12}" width="30" height="10" rx="3" fill="${WHITE}"/><rect x="${lx - 7}" y="${y + 20}" width="30" height="5" rx="2" fill="${rim}"/>` +
  `<rect x="${rx}" y="${y}" width="16" height="14" fill="#2a2e36"/><rect x="${rx - 7}" y="${y + 12}" width="30" height="10" rx="3" fill="${WHITE}"/><rect x="${rx - 7}" y="${y + 20}" width="30" height="5" rx="2" fill="${rim}"/>`;
const hand = (x, y, flip, rim) =>
  `<g transform="translate(${x},${y}) scale(${flip ? -1 : 1},1)"><rect x="-9" y="-14" width="18" height="16" rx="4" fill="${WHITE}"/><rect x="-9" y="-4" width="18" height="5" fill="${rim}"/><path d="M-10,4 a10,10 0 1,0 20,0" stroke="${WHITE}" stroke-width="7" fill="none" stroke-linecap="round"/></g>`;
const hands = (rim, lx = 74, rx = 190, y = 170) => hand(lx, y, false, rim) + hand(rx, y, true, rim);
const screen = (id, rim, d, extra = "") =>
  `<path d="${d}" fill="url(#face-${id})" stroke="${rim}" stroke-width="7" stroke-linejoin="round" filter="url(#glow-${id})"${extra}/>`;

function gearPath(cx, cy, rOut, rIn, teeth) {
  const pts = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    const w = step * 0.22;
    for (const [ang, r] of [[a - step / 2 + w, rIn], [a - w * 1.1, rOut], [a + w * 1.1, rOut], [a + step / 2 - w, rIn]])
      pts.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`);
  }
  return `M${pts.join(" L")} Z`;
}

const BOTS = {
  // Earth / storage: a chunky boulder that is secretly a hard drive.
  bouldrive: (id) => {
    const rim = "#D4B483";
    return head(id, rim, "#4a3a22", "#16140f") +
      feet(rim, 100, 148) + hands(rim, 70, 194, 168) +
      screen(id, rim, "M96,96 L122,82 L162,86 L184,110 L186,166 L174,200 L94,200 L78,172 L78,120 Z") +
      `<g stroke="${rim}" stroke-width="3" fill="none" opacity=".5"><path d="M92,184 L104,176 L102,166"/><path d="M178,120 L166,126 L170,138"/></g>` +
      `<g filter="url(#glow-${id})"><rect x="112" y="60" width="26" height="20" rx="6" fill="${rim}"/><rect x="136" y="68" width="20" height="14" rx="5" fill="#B8956A"/><rect x="124" y="48" width="16" height="14" rx="5" fill="#E8CFA8"/></g>` +
      `<circle cx="168" cy="186" r="5" fill="#7CFF8A" filter="url(#glow-${id})"/>` +
      `<rect x="104" y="134" width="20" height="14" rx="3" fill="#fff"/><rect x="140" y="134" width="20" height="14" rx="3" fill="#fff"/>` +
      `<path d="M120.0,168 Q132,176 144.0,168" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Sound: a speaker screen wearing headphones, notes bouncing off it.
  chirpix: (id) => {
    const rim = "#FF6FB5";
    return head(id, rim, "#5a1f43", "#160f1d") +
      feet(rim) + hands(rim) +
      `<path d="M78,128 C78,62 186,62 186,128" stroke="${WHITE}" stroke-width="8" fill="none" stroke-linecap="round"/>` +
      screen(id, rim, "M100,92 H164 Q182,92 182,110 V182 Q182,200 164,200 H100 Q82,200 82,182 V110 Q82,92 100,92 Z") +
      `<g filter="url(#glow-${id})"><rect x="66" y="116" width="20" height="38" rx="9" fill="${rim}"/><rect x="178" y="116" width="20" height="38" rx="9" fill="${rim}"/></g>` +
      `<g fill="${rim}" opacity=".55"><rect x="104" y="184" width="6" height="8" rx="1"/><rect x="114" y="180" width="6" height="12" rx="1"/><rect x="124" y="176" width="6" height="16" rx="1"/><rect x="134" y="180" width="6" height="12" rx="1"/><rect x="144" y="184" width="6" height="8" rx="1"/><rect x="154" y="182" width="6" height="10" rx="1"/></g>` +
      `<g fill="${rim}" filter="url(#glow-${id})"><rect x="196" y="52" width="5" height="26" fill="#FFB3DA"/><ellipse cx="192" cy="78" rx="8" ry="6" fill="#FFB3DA"/><path d="M201,52 Q212,56 210,66 Q206,60 201,60 Z" fill="#FFB3DA"/></g>` +
      `<circle cx="113" cy="136" r="8" fill="#fff"/><circle cx="151" cy="136" r="8" fill="#fff"/>` +
      `<path d="M120.0,156 H144 Q144,170 132,170 Q120,170 120,156 Z" fill="#fff"/>` + tail;
  },
  // Toxic slime: a bubbling goo blob that drips but stays friendly.
  gloopix: (id) => {
    const rim = "#A6FF3D";
    return head(id, rim, "#2f4a12", "#10160c") +
      feet(rim) + hands(rim, 70, 194, 172) +
      screen(id, rim, "M132,92 C150,92 160,100 166,112 C172,104 180,108 178,118 C176,126 172,128 174,136 C182,150 190,168 190,182 C190,196 178,202 164,200 L100,200 C86,202 74,196 74,182 C74,168 82,150 90,136 C94,124 104,92 132,92 Z") +
      `<path d="M166,112 C168,124 170,130 168,140" stroke="${rim}" stroke-width="5" fill="none" stroke-linecap="round" opacity=".8"/><circle cx="168" cy="148" r="5" fill="${rim}" filter="url(#glow-${id})"/>` +
      `<g filter="url(#glow-${id})"><circle cx="114" cy="78" r="8" fill="#C77DFF"/><circle cx="136" cy="66" r="11" fill="${rim}"/><circle cx="152" cy="54" r="6" fill="#C77DFF"/><circle cx="139" cy="62" r="3.5" fill="#fff" opacity=".8"/></g>` +
      `<g fill="${rim}" opacity=".4"><circle cx="172" cy="186" r="4"/><circle cx="92" cy="176" r="3"/></g>` +
      `<circle cx="114" cy="146" r="10" fill="#fff"/><circle cx="150" cy="146" r="10" fill="#fff"/>` +
      `<path d="M118.0,172 Q125,178 132,172 Q139,178 146,172" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Bug: a computer-mouse beetle. Button seam for wing cases, scroll wheel, cable antenna.
  clickbug: (id) => {
    const rim = "#2FE0B0";
    return head(id, rim, "#124a3c", "#0e1716") +
      feet(rim) + hands(rim) +
      `<path d="M132,82 C132,62 150,54 160,46" stroke="${WHITE}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M132,82 C132,62 114,54 104,46" stroke="${WHITE}" stroke-width="4" fill="none" stroke-linecap="round"/>` +
      `<g filter="url(#glow-${id})"><circle cx="160" cy="46" r="6" fill="${rim}"/><circle cx="104" cy="46" r="6" fill="${rim}"/></g>` +
      screen(id, rim, "M132,82 C166,82 182,108 182,146 C182,182 162,202 132,202 C102,202 82,182 82,146 C82,108 98,82 132,82 Z") +
      `<path d="M132,85 V118" stroke="${rim}" stroke-width="3" opacity=".7"/><rect x="127" y="96" width="10" height="16" rx="5" fill="${rim}" filter="url(#glow-${id})"/>` +
      `<g fill="${rim}" opacity=".45"><circle cx="104" cy="178" r="4"/><circle cx="160" cy="178" r="4"/><circle cx="132" cy="188" r="3"/></g>` +
      `<ellipse cx="114" cy="142" rx="8" ry="11" fill="#fff"/><ellipse cx="150" cy="142" rx="8" ry="11" fill="#fff"/>` +
      `<path d="M124.0,166 Q132,173 140.0,166" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Fighting: an old computer punch card with a sweatband and boxing gloves.
  punchkard: (id) => {
    const rim = "#6C83FF";
    const glove = (x, flip) => `<g transform="translate(${x},166) scale(${flip ? -1 : 1},1)"><rect x="-16" y="-18" width="30" height="30" rx="12" fill="#FFB65C"/><rect x="-18" y="-6" width="12" height="14" rx="5" fill="#F29A3A"/><rect x="-14" y="10" width="24" height="8" rx="2" fill="${WHITE}"/><rect x="-14" y="14" width="24" height="4" fill="${rim}"/></g>`;
    return head(id, rim, "#1f2a6b", "#10122a") +
      feet(rim) +
      screen(id, rim, "M100,84 H180 V200 H84 V100 Z") +
      `<rect x="84" y="102" width="96" height="14" fill="#FFB65C"/><path d="M180,106 L198,98 L196,112 Z" fill="#FFB65C"/><path d="M180,110 L200,116 L192,124 Z" fill="#F29A3A"/>` +
      `<g fill="${rim}" opacity=".55"><rect x="96" y="172" width="5" height="9" rx="1"/><rect x="108" y="180" width="5" height="9" rx="1"/><rect x="120" y="172" width="5" height="9" rx="1"/><rect x="132" y="184" width="5" height="9" rx="1"/><rect x="144" y="176" width="5" height="9" rx="1"/><rect x="156" y="182" width="5" height="9" rx="1"/><rect x="168" y="172" width="5" height="9" rx="1"/></g>` +
      glove(72, false) + glove(192, true) +
      `<polygon points="102.0,132.0 124.0,138.0 124.0,150.0 104.0,150.0" fill="#fff"/><polygon points="140.0,138.0 162.0,132.0 160.0,150.0 140.0,150.0" fill="#fff"/>` +
      `<path d="M118.0,162 Q132,172 146.0,162" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Steel: a gear-shaped body with a bolt antenna.
  gearbit: (id) => {
    const rim = "#9FB4CC";
    return head(id, rim, "#2c3a4a", "#10141a") +
      feet(rim) + hands(rim, 70, 194, 168) +
      `<rect x="128" y="50" width="8" height="26" fill="${WHITE}"/><g filter="url(#glow-${id})"><polygon points="132,38 144,45 144,59 132,66 120,59 120,45" fill="${rim}"/><circle cx="132" cy="52" r="5" fill="#4DE8FF"/></g>` +
      screen(id, rim, gearPath(132, 142, 64, 52, 10)) +
      `<g fill="${rim}" opacity=".7"><circle cx="102" cy="112" r="3.5"/><circle cx="162" cy="112" r="3.5"/><circle cx="102" cy="172" r="3.5"/><circle cx="162" cy="172" r="3.5"/></g>` +
      `<rect x="102" y="128" width="60" height="22" rx="8" fill="#4DE8FF" opacity=".16"/>` +
      `<rect x="108" y="133" width="18" height="12" rx="2" fill="#fff"/><rect x="138" y="133" width="18" height="12" rx="2" fill="#fff"/>` +
      `<path d="M120.0,166 H144" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Night / dark mode: a crescent-moon screen with a sleepy cap of stars.
  noctix: (id) => {
    const rim = "#DCD4FF";
    return head(id, rim, "#262352", "#0c0b1c") +
      feet(rim, 100, 146) + hands(rim, 72, 190, 170) +
      screen(id, rim, "M100,88 H164 Q182,88 182,106 V182 Q182,200 164,200 H100 Q82,200 82,182 V106 Q82,88 100,88 Z") +
      `<g filter="url(#glow-${id})"><path d="M120,46 A26,26 0 1 0 150,82 A20,20 0 1 1 120,46 Z" fill="#FFD86B"/></g>` +
      `<g fill="#FFD86B"><rect x="168" y="56" width="5" height="5"/><rect x="186" y="74" width="4" height="4"/><rect x="88" y="64" width="4" height="4"/></g>` +
      `<g fill="${rim}" opacity=".35"><rect x="96" y="178" width="3" height="3"/><rect x="160" y="104" width="3" height="3"/><rect x="168" y="182" width="3" height="3"/></g>` +
      `<path d="M102,142 Q113,132 124,142" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M140,142 Q151,132 162,142" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>` +
      `<path d="M126.0,164 Q132,168 138.0,164" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Psychic: a floating screen with a loading-ring halo and a pixel third eye. No feet: it hovers.
  mindloop: (id) => {
    const rim = "#E85CFF";
    return head(id, rim, "#4a1a5a", "#140c1e") +
      `<ellipse cx="132" cy="222" rx="34" ry="6" fill="${rim}" opacity=".25"/>` +
      hands(rim, 70, 194, 156) +
      `<g filter="url(#glow-${id})" fill="none" stroke-linecap="round"><ellipse cx="132" cy="60" rx="40" ry="11" stroke="${rim}" stroke-width="5" stroke-dasharray="20 9"/></g>` +
      screen(id, rim, "M104,82 H160 Q182,82 182,104 V170 Q182,192 160,192 H104 Q82,192 82,170 V104 Q82,82 104,82 Z") +
      `<rect x="126" y="98" width="12" height="12" rx="2" fill="${rim}" filter="url(#glow-${id})"/><rect x="130" y="102" width="4" height="4" fill="#fff"/>` +
      
      `<rect x="104" y="128" width="20" height="16" rx="8" fill="#fff"/><rect x="140" y="128" width="20" height="16" rx="8" fill="#fff"/>` +
      `<path d="M124.0,158 Q132,164 140.0,158" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Holiday (Dec 2026, exclusive): a round tree ornament with a gold cap and hook. Earned by filling the Holiday Tree.
  baublebit: (id) => {
    const rim = "#FF5466";
    return head(id, rim, "#5a1622", "#170a10") +
      feet(rim, 102, 146) + hands(rim, 70, 194, 168) +
      `<g filter="url(#glow-${id})" fill="none"><path d="M124,78 Q124,54 132,54 Q140,54 140,78" stroke="#FFD36B" stroke-width="5" stroke-linecap="round"/></g>` +
      `<rect x="112" y="76" width="40" height="18" rx="4" fill="#FFD36B" filter="url(#glow-${id})"/><g stroke="#B8862A" stroke-width="2.5"><path d="M120,79 V91"/><path d="M128,79 V91"/><path d="M136,79 V91"/><path d="M144,79 V91"/></g>` +
      `<circle cx="132" cy="148" r="56" fill="url(#face-${id})" stroke="${rim}" stroke-width="7" filter="url(#glow-${id})"/>` +
      `<path d="M80,170 Q132,190 184,170" stroke="#FFD36B" stroke-width="5" fill="none" opacity=".75" stroke-linecap="round"/>` +
      `<g fill="#FFD36B" opacity=".9"><rect x="100" y="174" width="5" height="5" transform="rotate(45 102.5 176.5)"/><rect x="129" y="180" width="6" height="6" transform="rotate(45 132 183)"/><rect x="159" y="174" width="5" height="5" transform="rotate(45 161.5 176.5)"/></g>` +
      `<path d="M98,124 Q108,108 124,102" stroke="#fff" stroke-width="4" fill="none" opacity=".35" stroke-linecap="round"/>` +
      `<rect x="104" y="133" width="20" height="16" rx="8" fill="#fff"/><rect x="140" y="133" width="20" height="16" rx="8" fill="#fff"/>` +
      `<path d="M122.0,160 Q132,168 142.0,160" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
};

for (const [id, draw] of Object.entries(BOTS)) {
  writeFileSync(join(OUT, `cardbit-icon-${id}.svg`), draw(id));
  console.log("wrote", id);
}
