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
  // ---- Round 3 (Dec 12 2026): mission BitBots + Pack Pass BitBots. Each has its own silhouette. ----
  // Card: a torn-open booster pack.
  ripsnap: (id) => {
    const rim = "#3DE6B0";
    return head(id, rim, "#123F38", "#0c1614") +
      feet(rim) + hands(rim) +
      screen(id, rim, "M84,110 L96,100 L108,110 L120,100 L132,110 L144,100 L156,110 L168,100 L180,108 V200 H84 Z") +
      `<rect x="84" y="184" width="96" height="10" fill="${rim}" opacity=".35"/><g stroke="${rim}" stroke-width="2" opacity=".7"><path d="M92,184 V194"/><path d="M104,184 V194"/><path d="M116,184 V194"/><path d="M128,184 V194"/><path d="M140,184 V194"/><path d="M152,184 V194"/><path d="M164,184 V194"/><path d="M176,184 V194"/></g>` +
      `<g fill="#fff" opacity=".9"><path d="M64,70 l3,7 7,3 -7,3 -3,7 -3,-7 -7,-3 7,-3 Z"/><path d="M200,92 l2,5 5,2 -5,2 -2,5 -2,-5 -5,-2 5,-2 Z"/></g>` +
      `<rect x="104" y="132" width="20" height="16" rx="4" fill="#fff"/><rect x="140" y="132" width="20" height="16" rx="4" fill="#fff"/>` +
      `<path d="M118.0,158 H146 Q146,172 132,172 Q118,172 118,158 Z" fill="#fff"/>` + tail;
  },
  // Card: a treasure chest with a gold lock and loose coins.
  hoardrix: (id) => {
    const rim = "#3D7BFF";
    return head(id, rim, "#15265C", "#0b1020") +
      feet(rim) + hands(rim, 72, 192, 172) +
      `<path d="M80,118 Q80,90 132,90 Q184,90 184,118 Z" fill="#1d2433" stroke="${rim}" stroke-width="7" stroke-linejoin="round" filter="url(#glow-${id})"/>` +
      `<g stroke="${rim}" stroke-width="3" opacity=".55"><path d="M104,94 V116"/><path d="M160,94 V116"/></g>` +
      screen(id, rim, "M84,120 H180 V192 Q180,200 172,200 H92 Q84,200 84,192 Z") +
      `<g stroke="${rim}" stroke-width="3" opacity=".4"><path d="M104,124 V196"/><path d="M160,124 V196"/></g>` +
      `<g filter="url(#glow-${id})"><rect x="122" y="112" width="20" height="18" rx="4" fill="#FFD23D"/></g><circle cx="132" cy="119" r="3" fill="#3F3510"/><rect x="131" y="120" width="2" height="6" fill="#3F3510"/>` +
      `<g fill="#FFD23D" filter="url(#glow-${id})"><circle cx="70" cy="206" r="6"/><circle cx="196" cy="208" r="5"/></g>` +
      `<circle cx="114" cy="148" r="9" fill="#fff"/><circle cx="150" cy="148" r="9" fill="#fff"/>` +
      `<path d="M120.0,170 Q132,178 144.0,170" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Fire: a rocket capsule with fins, exhaust flames and speed lines. A thousand rips at full throttle.
  blitzrip: (id) => {
    const rim = "#FF8A2B";
    return head(id, rim, "#4A2410", "#160c08") +
      `<g stroke="${rim}" stroke-width="4" stroke-linecap="round" opacity=".5"><path d="M30,100 H62"/><path d="M22,122 H58"/><path d="M36,144 H60"/></g>` +
      `<path d="M118,198 Q132,236 146,198 Z" fill="#FFC15C" filter="url(#glow-${id})"/><path d="M125,198 Q132,220 139,198 Z" fill="#fff"/>` +
      feet(rim, 98, 150) +
      `<g fill="${rim}" filter="url(#glow-${id})"><path d="M88,150 L62,196 L90,186 Z"/><path d="M176,150 L202,196 L174,186 Z"/></g>` +
      screen(id, rim, "M132,58 C162,74 180,102 180,140 V190 Q180,200 170,200 H94 Q84,200 84,190 V140 C84,102 102,74 132,58 Z") +
      hands(rim, 72, 192, 160) +
      `<circle cx="132" cy="84" r="7" fill="#FFC15C" filter="url(#glow-${id})"/><circle cx="132" cy="84" r="3" fill="#fff"/>` +
      `<path d="M92,108 Q132,96 172,108" stroke="${rim}" stroke-width="3" fill="none" opacity=".6"/>` +
      `<g fill="${rim}" opacity=".55"><rect x="100" y="180" width="64" height="4" rx="2"/></g>` +
      `<polygon points="104.0,128.0 124.0,134.0 124.0,146.0 106.0,146.0" fill="#fff"/><polygon points="140.0,134.0 160.0,128.0 158.0,146.0 140.0,146.0" fill="#fff"/>` +
      `<path d="M118.0,160 Q132,172 146.0,160" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Holo: a cut gem with crown facets and holo sparkles.
  prismote: (id) => {
    const rim = "#B45CFF";
    const sp = (x, y, s, c) => `<path d="M${x},${y - s} Q${x},${y} ${x + s},${y} Q${x},${y} ${x},${y + s} Q${x},${y} ${x - s},${y} Q${x},${y} ${x},${y - s} Z" fill="${c}"/>`;
    return head(id, rim, "#33175A", "#110a1c") +
      feet(rim, 106, 142) + hands(rim, 70, 194, 166) +
      screen(id, rim, "M106,82 H158 L188,114 L170,184 L148,200 H116 L94,184 L76,114 Z") +
      `<g stroke="${rim}" stroke-width="3" fill="none" opacity=".6" stroke-linejoin="round"><path d="M78,114 H186"/><path d="M106,84 L118,114 L132,84 L146,114 L158,84"/><path d="M98,186 L116,176 H148 L166,186"/></g>` +
      `<g fill="#FF6FD8" opacity=".35"><path d="M118,114 L132,86 L146,114 Z"/></g>` +
      `<g filter="url(#glow-${id})">${sp(64, 70, 10, "#7DF3EA")}${sp(204, 84, 8, "#FF6FD8")}${sp(196, 186, 6, "#fff")}${sp(54, 160, 6, "#FF6FD8")}</g>` +
      `<ellipse cx="114" cy="144" rx="9" ry="12" fill="#fff"/><ellipse cx="150" cy="144" rx="9" ry="12" fill="#fff"/>` +
      `<path d="M124.0,168 Q132,175 140.0,168" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Gold: a royal crest shield with a crown and a red cape.
  regalith: (id) => {
    const rim = "#FFD23D";
    return head(id, rim, "#3F3510", "#14110a") +
      `<path d="M86,104 L58,212 H206 L178,104 Z" fill="#B3263A"/><path d="M86,104 L74,212" stroke="#7a1626" stroke-width="3"/><path d="M178,104 L190,212" stroke="#7a1626" stroke-width="3"/>` +
      feet(rim, 104, 144) + hands(rim, 72, 192, 166) +
      screen(id, rim, "M84,98 H180 V148 C180,178 160,194 132,206 C104,194 84,178 84,148 Z") +
      `<g filter="url(#glow-${id})"><path d="M100,98 L98,64 L116,80 L132,56 L148,80 L166,64 L164,98 Z" fill="${rim}"/></g>` +
      `<circle cx="132" cy="80" r="5" fill="#FF5A5A"/><circle cx="112" cy="88" r="3.5" fill="#3DE6B0"/><circle cx="152" cy="88" r="3.5" fill="#3DE6B0"/>` +
      `<path d="M114,178 L132,190 L150,178" stroke="${rim}" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/>` +
      `<rect x="104" y="130" width="22" height="13" rx="3" fill="#fff"/><rect x="138" y="130" width="22" height="13" rx="3" fill="#fff"/>` +
      `<path d="M120.0,158 Q134,166 146.0,156" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Vintage: a cassette tape with a rewind label, tape window and spinning reels.
  rewindle: (id) => {
    const rim = "#F2B66B";
    return head(id, rim, "#3D2A14", "#140e08") +
      feet(rim) + hands(rim, 62, 202, 168) +
      screen(id, rim, "M78,100 H186 Q194,100 194,108 V192 Q194,200 186,200 H78 Q70,200 70,192 V108 Q70,100 78,100 Z") +
      `<rect x="84" y="108" width="96" height="14" rx="3" fill="${rim}" opacity=".9"/><g fill="#3D2A14"><path d="M126,110 L116,115 L126,120 Z"/><path d="M136,110 L126,115 L136,120 Z"/></g>` +
      `<path d="M98,200 L106,180 H158 L166,200" stroke="${rim}" stroke-width="3" fill="none" opacity=".7"/>` +
      `<g stroke="${rim}" stroke-width="3" fill="none" filter="url(#glow-${id})"><circle r="6" cx="118" cy="190"/><circle r="6" cx="146" cy="190"/></g>` +
      `<g fill="${rim}" opacity=".6"><circle cx="80" cy="112" r="2.5"/><circle cx="184" cy="112" r="2.5"/><circle cx="80" cy="188" r="2.5"/><circle cx="184" cy="188" r="2.5"/></g>` +
      `<g filter="url(#glow-${id})" fill="#FFE0B0"><rect x="196" y="62" width="4" height="20"/><ellipse cx="193" cy="82" rx="6" ry="4.5"/><rect x="60" y="74" width="4" height="16"/><ellipse cx="57" cy="90" rx="5" ry="4"/></g>` +
      `<rect x="104" y="136" width="20" height="16" rx="8" fill="#fff"/><rect x="140" y="136" width="20" height="16" rx="8" fill="#fff"/>` +
      `<path d="M122.0,164 Q132,172 142.0,164" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Earth / shipping: an open shipping box with flaps up, packing tape and a mailing label.
  boxtrot: (id) => {
    const rim = "#D9A66B";
    return head(id, rim, "#3A2A18", "#120e09") +
      feet(rim) + hands(rim) +
      `<g stroke="${rim}" stroke-width="6" stroke-linejoin="round" fill="#2a241e"><path d="M84,104 L56,80 L94,74 L118,104 Z"/><path d="M180,104 L208,80 L170,74 L146,104 Z"/></g>` +
      screen(id, rim, "M84,102 H180 V200 H84 Z") +
      `<rect x="84" y="102" width="96" height="10" fill="#C08C55" opacity=".85"/>` +
      `<rect x="148" y="174" width="24" height="18" rx="2" fill="${WHITE}"/><g stroke="#3A2A18" stroke-width="2"><path d="M152,180 H166"/><path d="M152,186 H162"/></g>` +
      `<g stroke="${rim}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"><path d="M96,190 V176 M91,181 L96,176 L101,181"/><path d="M108,190 V176 M103,181 L108,176 L113,181"/></g>` +
      `<g stroke="#7CFF8A" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"><path d="M70,214 Q78,206 86,214"/><path d="M178,216 Q186,208 194,216"/></g>` +
      `<rect x="104" y="132" width="20" height="16" rx="3" fill="#fff"/><rect x="140" y="132" width="20" height="16" rx="3" fill="#fff"/>` +
      `<path d="M120.0,158 Q132,168 144.0,158" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Gold: a ridged coin in a magician's top hat, waving a star wand.
  coinjure: (id) => {
    const rim = "#FFE03D";
    return head(id, rim, "#3D3412", "#141209") +
      feet(rim) + hands(rim, 72, 192, 172) +
      screen(id, rim, gearPath(132, 146, 58, 54, 30)) +
      `<circle cx="132" cy="146" r="44" fill="none" stroke="${rim}" stroke-width="3" opacity=".45"/>` +
      `<rect x="106" y="50" width="52" height="40" rx="3" fill="#1e2028" stroke="${rim}" stroke-width="3"/><rect x="106" y="76" width="52" height="9" fill="#B45CFF"/><rect x="94" y="88" width="76" height="9" rx="4.5" fill="#1e2028" stroke="${rim}" stroke-width="3"/>` +
      `<path d="M196,164 L214,128" stroke="${WHITE}" stroke-width="5" stroke-linecap="round"/>` +
      `<g filter="url(#glow-${id})" fill="${rim}"><path d="M216,108 l5,10 11,2 -8,8 2,11 -10,-5 -10,5 2,-11 -8,-8 11,-2 Z"/></g>` +
      `<g fill="#fff" opacity=".85"><rect x="200" y="96" width="4" height="4"/><rect x="232" y="132" width="4" height="4"/><rect x="190" y="118" width="3" height="3"/></g>` +
      `<circle cx="114" cy="142" r="8" fill="#fff"/><circle cx="150" cy="142" r="8" fill="#fff"/>` +
      `<path d="M120.0,164 Q132,174 144.0,164" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Electric / time: an hourglass. Face in the top bulb, glowing sand piling up in the bottom.
  chronobble: (id) => {
    const rim = "#4CD8FF";
    return head(id, rim, "#123A4C", "#0a1218") +
      feet(rim, 102, 146, 206) + hands(rim, 74, 190, 132) +
      `<g fill="${WHITE}"><rect x="84" y="80" width="6" height="124"/><rect x="174" y="80" width="6" height="124"/></g>` +
      screen(id, rim, "M94,84 H170 C170,124 144,134 144,146 C144,158 170,168 170,202 H94 C94,168 120,158 120,146 C120,134 94,124 94,84 Z") +
      `<path d="M102,198 Q132,166 162,198 Z" fill="#FFD23D" opacity=".9"/><path d="M132,146 V184" stroke="#FFD23D" stroke-width="3" stroke-dasharray="4 4"/>` +
      `<g filter="url(#glow-${id})" fill="${rim}"><rect x="76" y="72" width="112" height="12" rx="4"/><rect x="76" y="200" width="112" height="10" rx="4"/></g>` +
      `<g filter="url(#glow-${id})"><path d="M204,52 L194,72 H204 L198,90 L214,66 H204 L210,52 Z" fill="#FFE14D"/></g>` +
      `<rect x="108" y="98" width="16" height="16" rx="8" fill="#fff"/><rect x="140" y="98" width="16" height="16" rx="8" fill="#fff"/>` +
      `<path d="M124.0,122 Q132,128 140.0,122" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Grass / explorer: binoculars for a body, a pith helmet with a leaf badge.
  dexplorer: (id) => {
    const rim = "#6BE03D";
    return head(id, rim, "#1C3D12", "#0b140a") +
      feet(rim, 100, 148, 190) + hands(rim, 66, 198, 180) +
      screen(id, rim, "M132,114 C140,106 150,104 160,104 C186,104 198,124 198,146 C198,168 186,188 160,188 C150,188 140,184 132,178 C124,184 114,188 104,188 C78,188 66,168 66,146 C66,124 78,104 104,104 C114,104 124,106 132,114 Z") +
      `<g fill="none" stroke="${rim}" stroke-width="3" opacity=".55"><circle r="24" cx="104" cy="146"/><circle r="24" cx="160" cy="146"/></g>` +
      `<path d="M96,108 Q98,68 132,66 Q166,68 168,108 Z" fill="#C9B27A"/><ellipse cx="132" cy="108" rx="52" ry="8" fill="#A8905A"/><rect x="98" y="94" width="68" height="7" fill="#7a6438"/>` +
      `<g filter="url(#glow-${id})"><path d="M132,72 C144,74 146,86 134,90 C126,86 124,78 132,72 Z" fill="${rim}"/></g>` +
      `<circle cx="104" cy="146" r="11" fill="#fff"/><circle cx="160" cy="146" r="11" fill="#fff"/>` +
      `<path d="M124.0,174 Q132,180 140.0,174" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Wind / shop: a shopping bag with a handle, a swinging price tag and a gust of air.
  haggleby: (id) => {
    const rim = "#FF6BC8";
    return head(id, rim, "#4a1a3c", "#150b14") +
      feet(rim) + hands(rim, 70, 194, 172) +
      `<path d="M108,108 C108,64 156,64 156,108" stroke="${WHITE}" stroke-width="7" fill="none" stroke-linecap="round"/>` +
      screen(id, rim, "M90,104 H174 L186,200 H78 Z") +
      `<path d="M88,120 H176" stroke="${rim}" stroke-width="3" opacity=".45"/>` +
      `<path d="M172,110 L194,124" stroke="${WHITE}" stroke-width="2.5"/><g transform="rotate(24 204 132)" filter="url(#glow-${id})"><path d="M192,124 H218 V142 H192 L184,133 Z" fill="${rim}"/><circle cx="191" cy="133" r="2.5" fill="#150b14"/></g>` +
      `<g stroke="#3DE6E0" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"><path d="M34,92 H64 Q74,92 72,82"/><path d="M40,112 H70"/></g>` +
      `<path d="M104,142 Q114,130 124,142" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M140,142 Q150,130 160,142" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>` +
      `<path d="M120.0,158 H144 Q144,172 132,172 Q120,172 120,158 Z" fill="#fff"/>` + tail;
  },
  // Sound / invite: a little astronaut helmet with an antenna that sends out a beacon signal.
  beckonaut: (id) => {
    const rim = "#FF5A5A";
    return head(id, rim, "#4A1616", "#170a0a") +
      `<g fill="#2a2e36" stroke="${rim}" stroke-width="4"><rect x="70" y="116" width="18" height="54" rx="8"/><rect x="176" y="116" width="18" height="54" rx="8"/></g>` +
      feet(rim, 102, 146, 202) + hands(rim, 70, 194, 182) +
      `<path d="M132,90 V60" stroke="${WHITE}" stroke-width="5"/>` +
      `<g filter="url(#glow-${id})"><circle cx="132" cy="54" r="8" fill="${rim}"/></g>` +
      `<g stroke="${rim}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"><path d="M114,42 Q108,54 114,66"/><path d="M150,42 Q156,54 150,66"/><path d="M102,34 Q92,54 102,74" opacity=".6"/><path d="M162,34 Q172,54 162,74" opacity=".6"/></g>` +
      `<circle cx="132" cy="146" r="58" fill="url(#face-${id})" stroke="${rim}" stroke-width="7" filter="url(#glow-${id})"/>` +
      `<path d="M94,118 Q104,100 124,96" stroke="#fff" stroke-width="5" fill="none" opacity=".35" stroke-linecap="round"/>` +
      `<rect x="98" y="192" width="68" height="12" rx="6" fill="${WHITE}"/><rect x="98" y="198" width="68" height="4" fill="${rim}"/>` +
      `<rect x="104" y="134" width="20" height="16" rx="8" fill="#fff"/><rect x="140" y="134" width="20" height="16" rx="8" fill="#fff"/>` +
      `<path d="M122.0,164 Q132,172 142.0,164" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Water / Pack Pass Plus: a heart with a heartbeat line, plus-sign sparkles and droplets.
  pulsaroo: (id) => {
    const rim = "#3DE6D0";
    return head(id, rim, "#123F44", "#0a1416") +
      feet(rim, 108, 140, 194) + hands(rim, 74, 190, 150) +
      screen(id, rim, "M132,202 C96,178 72,152 72,120 C72,98 88,82 108,82 C120,82 128,90 132,100 C136,90 144,82 156,82 C176,82 192,98 192,120 C192,152 168,178 132,202 Z") +
      `<path d="M86,112 H110 L116,100 L124,124 L132,94 L138,118 L144,110 H178" stroke="${rim}" stroke-width="3.5" fill="none" stroke-linejoin="round" stroke-linecap="round" filter="url(#glow-${id})"/>` +
      `<g fill="${rim}" filter="url(#glow-${id})"><path d="M206,60 h4 v8 h8 v4 h-8 v8 h-4 v-8 h-8 v-4 h8 Z"/></g>` +
      `<g fill="#A0FFF2" opacity=".8"><path d="M54,92 Q60,102 54,106 Q48,102 54,92 Z"/><path d="M206,170 Q212,180 206,184 Q200,180 206,170 Z"/></g>` +
      `<circle cx="114" cy="138" r="9" fill="#fff"/><circle cx="150" cy="138" r="9" fill="#fff"/>` +
      `<path d="M122.0,158 Q132,166 142.0,158" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Gold / Gold Rush night (Trevor, Dec 16 2026: limited mission reward): a lumpy gold nugget wearing a miner's hard hat
  // with a glowing headlamp, a pickaxe over one shoulder and gold dust sparkling around it.
  prospix: (id) => {
    const rim = "#FFC93D";
    // Pickaxe (Dec 16 2026 cleanup, Trevor): drawn behind the body so the hat covers the inner tip. Local frame: the
    // handle runs down +y from the head at 0,0 and passes through the right hand at 0,78; the steel head is a
    // two-pointed arc centred on the handle with an eye collar, and the handle has a darker wrapped grip.
    const pick = `<g transform="translate(213.5,91.2) rotate(10)">` +
      `<rect x="-5" y="-2" width="10" height="112" rx="5" fill="#9A6A3C" stroke="#5E3B1C" stroke-width="2"/>` +
      `<rect x="-2" y="4" width="2.5" height="100" rx="1.2" fill="#C38E58" opacity=".55"/>` +
      `<g fill="#4A2E16"><rect x="-6" y="62" width="12" height="4" rx="2"/><rect x="-6" y="69" width="12" height="4" rx="2"/><rect x="-6" y="88" width="12" height="4" rx="2"/><rect x="-6" y="95" width="12" height="4" rx="2"/></g>` +
      `<path d="M-40,20 Q-20,-6 0,-7 Q20,-6 40,20 Q20,4 0,4 Q-20,4 -40,20 Z" fill="#D4DAE3" stroke="#6B7383" stroke-width="2.5" stroke-linejoin="round"/>` +
      `<path d="M-30,10 Q-14,-2 0,-3 Q14,-2 30,10" stroke="#fff" stroke-width="2" fill="none" opacity=".7" stroke-linecap="round"/>` +
      `<rect x="-8" y="-9" width="16" height="16" rx="3" fill="#8A93A3" stroke="#4E5563" stroke-width="2"/></g>`;
    return head(id, rim, "#3D2C0E", "#120d06") +
      feet(rim, 100, 148) +
      pick +
      screen(id, rim, "M92,108 C100,94 120,92 132,98 C146,90 170,94 182,110 C194,124 190,140 194,154 C198,174 182,198 158,200 C144,204 120,204 104,200 C82,196 70,178 74,158 C70,140 80,120 92,108 Z") +
      `<g fill="${rim}" opacity=".35"><path d="M160,176 l10,-6 6,10 -10,6 Z"/><path d="M94,182 l8,-4 4,8 -8,4 Z"/></g>` +
      `<path d="M96,104 Q100,62 132,60 Q164,62 168,104 Z" fill="#F2B21E" stroke="#9c6b10" stroke-width="3"/><rect x="86" y="100" width="92" height="10" rx="5" fill="#E0A114" stroke="#9c6b10" stroke-width="3"/><path d="M132,62 V100" stroke="#9c6b10" stroke-width="3" opacity=".6"/>` +
      `<g filter="url(#glow-${id})"><circle cx="150" cy="80" r="9" fill="#FFF7C8"/><circle cx="150" cy="80" r="4.5" fill="#fff"/></g>` +
      `<g filter="url(#glow-${id})" fill="${rim}"><path d="M56,88 l3,7 7,3 -7,3 -3,7 -3,-7 -7,-3 7,-3 Z"/><path d="M212,188 l2.5,6 6,2.5 -6,2.5 -2.5,6 -2.5,-6 -6,-2.5 6,-2.5 Z"/></g>` +
      `<g fill="#fff" opacity=".85"><rect x="70" y="132" width="4" height="4"/><rect x="48" y="196" width="3" height="3"/><rect x="216" y="128" width="3" height="3"/></g>` +
      hands(rim, 68, 200, 168) +
      `<rect x="104" y="138" width="20" height="16" rx="4" fill="#fff"/><rect x="140" y="138" width="20" height="16" rx="4" fill="#fff"/>` +
      `<path d="M118.0,170 Q132,180 146.0,170" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Crown Pack launch night (Trevor, Dec 18 2026: "crown rush but make it 5 packs"): limited Crown Rush reward. A royal
  // crimson crest with a gold neon rim, a jeweled gold crown, a short royal cape behind it and a gold scepter with a
  // crimson orb in its right hand, with gold sparkles around it.
  majestro: (id) => {
    const rim = "#FFC24D";
    const crown = `<path d="M94,100 L90,62 L111,80 L132,52 L153,80 L174,62 L170,100 Z" fill="#F5B82E" stroke="#9c6b10" stroke-width="3" stroke-linejoin="round"/>` +
      `<rect x="90" y="94" width="84" height="12" rx="4" fill="#E0A114" stroke="#9c6b10" stroke-width="3"/>` +
      `<g filter="url(#glow-${id})"><circle cx="132" cy="80" r="6" fill="#FF3D6E"/><circle cx="108" cy="99" r="3.5" fill="#4DE8FF"/><circle cx="132" cy="100" r="3.5" fill="#FF3D6E"/><circle cx="156" cy="99" r="3.5" fill="#4DE8FF"/></g>` +
      `<g fill="#FFF4C9"><circle cx="90" cy="62" r="4"/><circle cx="132" cy="52" r="4.5"/><circle cx="174" cy="62" r="4"/></g>`;
    const cape = `<path d="M86,118 C66,150 62,186 70,212 L194,212 C202,186 198,150 178,118 Z" fill="#8E1530" stroke="#5a0b1d" stroke-width="3" stroke-linejoin="round"/>` +
      `<path d="M74,210 C80,188 84,160 96,132" stroke="#C4234A" stroke-width="4" fill="none" opacity=".6" stroke-linecap="round"/>` +
      `<path d="M190,210 C184,188 180,160 168,132" stroke="#C4234A" stroke-width="4" fill="none" opacity=".6" stroke-linecap="round"/>`;
    const scepter = `<g transform="translate(206,96) rotate(8)">` +
      `<rect x="-4" y="0" width="8" height="104" rx="4" fill="#E0A114" stroke="#9c6b10" stroke-width="2"/>` +
      `<g fill="#9c6b10"><rect x="-6" y="70" width="12" height="4" rx="2"/><rect x="-6" y="40" width="12" height="4" rx="2"/></g>` +
      `<path d="M-9,2 Q0,-6 9,2 Z" fill="#F5B82E" stroke="#9c6b10" stroke-width="2"/>` +
      `<g filter="url(#glow-${id})"><circle cx="0" cy="-10" r="10" fill="#FF3D6E" stroke="#FFC24D" stroke-width="2.5"/><circle cx="-3" cy="-13" r="3" fill="#fff" opacity=".8"/></g></g>`;
    return head(id, rim, "#4A0F1E", "#14070b") +
      cape + feet(rim, 102, 146) + scepter +
      screen(id, rim, "M94,108 H170 Q182,108 182,120 V158 Q182,192 132,206 Q82,192 82,158 V120 Q82,108 94,108 Z") +
      `<path d="M96,124 H168" stroke="${rim}" stroke-width="3" opacity=".4"/>` +
      crown +
      `<g filter="url(#glow-${id})" fill="${rim}"><path d="M52,96 l3,7 7,3 -7,3 -3,7 -3,-7 -7,-3 7,-3 Z"/><path d="M48,178 l2.5,6 6,2.5 -6,2.5 -2.5,6 -2.5,-6 -6,-2.5 6,-2.5 Z"/></g>` +
      `<g fill="#fff" opacity=".85"><rect x="66" y="128" width="4" height="4"/><rect x="222" y="196" width="3" height="3"/><rect x="40" y="140" width="3" height="3"/></g>` +
      hands(rim, 68, 200, 170) +
      `<rect x="104" y="138" width="20" height="16" rx="4" fill="#fff"/><rect x="140" y="138" width="20" height="16" rx="4" fill="#fff"/>` +
      `<path d="M118.0,170 Q132,180 146.0,170" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Electric / Pack Pass Pro: a processor chip with pins on every side and a lightning crest.
  voltara: (id) => {
    const rim = "#9A5CFF";
    const pins = [];
    for (let x = 98; x <= 162; x += 16) pins.push(`<rect x="${x}" y="84" width="6" height="14" rx="1"/>`);
    for (let y = 112; y <= 176; y += 16) pins.push(`<rect x="70" y="${y}" width="16" height="6" rx="1"/><rect x="178" y="${y}" width="16" height="6" rx="1"/>`);
    return head(id, rim, "#2A1660", "#0e0a1c") +
      feet(rim, 104, 144) + `<g fill="${WHITE}">${pins.join("")}</g>` + hands(rim, 70, 194, 182) +
      screen(id, rim, "M94,96 H170 Q180,96 180,106 V186 Q180,196 170,196 H94 Q84,196 84,186 V106 Q84,96 94,96 Z") +
      `<rect x="96" y="108" width="72" height="76" rx="6" fill="none" stroke="${rim}" stroke-width="2.5" opacity=".5"/>` +
      `<g stroke="#4DE8FF" stroke-width="2" opacity=".5" fill="none"><path d="M96,170 H108 L116,178"/><path d="M168,120 H158 L150,112"/></g>` +
      `<g filter="url(#glow-${id})"><path d="M138,38 L114,70 H130 L122,92 L150,58 H134 L144,38 Z" fill="#4DE8FF"/></g>` +
      `<rect x="102" y="130" width="24" height="12" rx="3" fill="#fff"/><rect x="138" y="130" width="24" height="12" rx="3" fill="#fff"/>` +
      `<path d="M120.0,160 Q132,166 144.0,158" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Mythic / Pack Pass Ultimate: a five-point star with a planet ring and a comet.
  supernoxx: (id) => {
    const rim = "#FFB84D";
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 40 : 72;
      pts.push(`${(132 + r * Math.cos(a)).toFixed(1)},${(146 + r * Math.sin(a)).toFixed(1)}`);
    }
    return head(id, rim, "#3a1f4a", "#0d0a18") +
      `<path d="M36,170 A100,24 -14 0 1 224,118" stroke="#FF6F9A" stroke-width="5" fill="none" opacity=".75"/>` +
      `<g filter="url(#glow-${id})"><circle cx="210" cy="52" r="7" fill="#fff"/><path d="M204,58 L168,90" stroke="#FFB84D" stroke-width="5" stroke-linecap="round" opacity=".7"/></g>` +
      feet(rim, 92, 156, 196) + hands(rim, 66, 198, 148) +
      screen(id, rim, `M${pts.join(" L")} Z`) +
      `<path d="M228,124 A100,24 -14 0 1 40,176" stroke="#FF6F9A" stroke-width="5" fill="none" filter="url(#glow-${id})"/>` +
      `<g fill="#fff" opacity=".85"><rect x="46" y="70" width="4" height="4"/><rect x="62" y="206" width="3" height="3"/><rect x="214" y="196" width="4" height="4"/></g>` +
      `<rect x="110" y="136" width="16" height="16" rx="8" fill="#fff"/><rect x="138" y="136" width="16" height="16" rx="8" fill="#fff"/>` +
      `<path d="M124.0,160 Q132,166 140.0,160" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // ---- Wave 4 (Trevor, Dec 30 2026): Levels 55 to 100. Bigger silhouettes and more moving parts as the level climbs. ----
  // Level 55. A little planet that keeps perfect time: clock ticks on its rim and two crossing orbits with moons.
  orbitick: (id) => {
    const rim = "#7FA8FF", warm = "#FFC27A";
    const ticks = Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6, big = i % 3 === 0; const p = (r) => `${(132 + r * Math.cos(a)).toFixed(1)},${(144 + r * Math.sin(a)).toFixed(1)}`; return `<path d="M${p(big ? 37 : 41)} L${p(46)}" stroke="${big ? warm : rim}" stroke-width="${big ? 4 : 2.5}" stroke-linecap="round"/>`; }).join("");
    const orbit = (rot, front, col) => `<path transform="rotate(${rot} 132 144)" d="M36,144 A96,26 0 0 ${front ? 0 : 1} 228,144" fill="none" stroke="${col}" stroke-width="4.5"${front ? ` filter="url(#glow-${id})"` : ' opacity=".5"'}/>`;
    return head(id, rim, "#22336b", "#0b0f20") +
      orbit(-24, false, rim) + orbit(24, false, warm) +
      feet(rim, 104, 144, 196) + hands(rim, 62, 202, 172) +
      screen(id, rim, "M132,90 A54,54 0 1 1 131.9,90 Z") + `<g opacity=".8">${ticks}</g>` +
      orbit(-24, true, rim) + orbit(24, true, warm) +
      `<g filter="url(#glow-${id})"><circle cx="220" cy="104" r="11" fill="${warm}"/><circle cx="44" cy="106" r="8" fill="#fff"/></g><circle cx="216" cy="100" r="3" fill="#fff"/><circle cx="224" cy="108" r="2" fill="#B8783A"/>` +
      `<path d="M132,88 V66" stroke="${WHITE}" stroke-width="5"/><g filter="url(#glow-${id})"><path d="M132,44 L140,56 L132,68 L124,56 Z" fill="${warm}"/></g>` +
      `<g fill="#fff" opacity=".85"><rect x="76" y="52" width="4" height="4"/><rect x="190" y="60" width="3" height="3"/><rect x="52" y="206" width="3" height="3"/></g>` +
      `<rect x="106" y="130" width="18" height="20" rx="8" fill="#fff"/><rect x="140" y="130" width="18" height="20" rx="8" fill="#fff"/>` +
      `<path d="M122.0,162 Q132,171 142.0,162" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Level 60 (Titan). A walking bank vault: armored shoulders, a three-spoke wheel for a crest and a combination dial.
  vaultitan: (id) => {
    const rim = "#FF9D5C", steel = "#8B94A5", dark = "#3A414F";
    const shoulder = (flip) => `<g transform="translate(132,0) scale(${flip ? -1 : 1},1)"><path d="M44,118 Q50,92 76,94 Q98,98 98,126 L94,146 L52,146 Z" fill="${dark}" stroke="${rim}" stroke-width="5" stroke-linejoin="round" filter="url(#glow-${id})"/><path d="M58,108 Q72,100 86,110" stroke="${steel}" stroke-width="4" fill="none" stroke-linecap="round"/><g fill="${steel}"><circle cx="64" cy="134" r="3.5"/><circle cx="82" cy="134" r="3.5"/></g></g>`;
    const spoke = (a) => `<g transform="rotate(${a} 132 62)"><rect x="128.5" y="34" width="7" height="28" rx="3" fill="${WHITE}"/><circle cx="132" cy="33" r="6.5" fill="${rim}"/></g>`;
    return head(id, rim, "#5a2f16", "#150c08") +
      shoulder(false) + shoulder(true) + feet(rim, 98, 150) +
      `<rect x="120" y="70" width="24" height="24" fill="${dark}"/><g filter="url(#glow-${id})">${[0, 120, 240].map(spoke).join("")}<circle cx="132" cy="62" r="19" fill="none" stroke="${rim}" stroke-width="5"/><circle cx="132" cy="62" r="8" fill="${WHITE}"/></g><circle cx="132" cy="62" r="3.5" fill="${dark}"/>` +
      screen(id, rim, "M102,86 H162 L188,112 V176 L164,202 H100 L76,176 V112 Z") +
      `<path d="M107,97 H157 L177,117 V171 L159,191 H105 L87,171 V117 Z" fill="none" stroke="${steel}" stroke-width="2.5" opacity=".6"/>` +
      `<g fill="${steel}"><circle cx="106" cy="98" r="4"/><circle cx="158" cy="98" r="4"/><circle cx="88" cy="118" r="4"/><circle cx="176" cy="118" r="4"/><circle cx="88" cy="170" r="4"/><circle cx="176" cy="170" r="4"/></g>` +
      `<g filter="url(#glow-${id})"><circle cx="132" cy="196" r="13" fill="${dark}" stroke="#4DE8FF" stroke-width="3.5"/></g><path d="M132,196 L138,189" stroke="#4DE8FF" stroke-width="3" stroke-linecap="round"/><g stroke="#4DE8FF" stroke-width="2"><path d="M132,186 v3"/><path d="M132,203 v3"/><path d="M122,196 h3"/><path d="M139,196 h3"/></g>` +
      hands(rim, 54, 210, 176) +
      `<polygon points="100.0,126.0 124.0,133.0 124.0,146.0 102.0,146.0" fill="#fff"/><polygon points="140.0,133.0 164.0,126.0 162.0,146.0 140.0,146.0" fill="#fff"/>` +
      `<path d="M118.0,163 H146" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Level 65. A deep-sea angler: a lure lamp, fins, sonar rings and a toothy grin.
  abyssonar: (id) => {
    const rim = "#1FD6C4", lamp = "#FFE27A";
    return head(id, rim, "#0c4250", "#050d16") +
      `<g stroke="${rim}" stroke-width="3" fill="none" opacity=".35"><circle cx="196" cy="62" r="24"/><circle cx="196" cy="62" r="38"/><circle cx="196" cy="62" r="53"/></g>` +
      `<g fill="#0f5a62" stroke="${rim}" stroke-width="5" stroke-linejoin="round"><path d="M88,122 L48,96 L58,124 L40,138 L62,146 L56,170 L90,158 Z"/><path d="M176,122 L212,104 L204,128 L222,140 L202,148 L208,170 L174,158 Z"/><path d="M106,100 L112,70 L128,88 L142,68 L150,98 Z"/></g>` +
      feet(rim, 106, 142, 198) +
      screen(id, rim, "M132,88 C172,88 192,116 192,146 C192,180 168,204 132,204 C96,204 72,180 72,146 C72,116 92,88 132,88 Z") +
      `<path d="M126,90 C120,48 160,30 194,54" stroke="${WHITE}" stroke-width="5" fill="none" stroke-linecap="round"/><g filter="url(#glow-${id})"><circle cx="196" cy="62" r="13" fill="${lamp}"/></g><circle cx="192" cy="58" r="4.5" fill="#fff"/>` +
      `<g fill="${rim}" opacity=".5"><circle cx="86" cy="150" r="4"/><circle cx="90" cy="164" r="3"/><circle cx="178" cy="150" r="4"/><circle cx="174" cy="164" r="3"/></g>` +
      `<g fill="none" stroke="#8CFFE9" stroke-width="2.5" opacity=".8"><circle cx="50" cy="70" r="6"/><circle cx="66" cy="50" r="4"/><circle cx="40" cy="198" r="4"/></g>` +
      hands(rim, 64, 200, 178) +
      `<circle cx="112" cy="134" r="11" fill="#fff"/><circle cx="152" cy="134" r="11" fill="#fff"/>` +
      `<path d="M106.0,162 L113,174 L120,162 L127,176 L132,164 L137,176 L144,162 L151,174 L158,162 Q132,152 106,162 Z" fill="#fff"/>` + tail;
  },
  // Level 70 (Celestial). A lynx drawn in the stars: tufted ears, a constellation across its brow and a comet tail.
  astrolynx: (id) => {
    const rim = "#8C7BFF", star = "#FFD98A";
    const st = (x, y, s, c = star) => `<path d="M${x},${y - s} L${x + s * 0.28},${y - s * 0.28} L${x + s},${y} L${x + s * 0.28},${y + s * 0.28} L${x},${y + s} L${x - s * 0.28},${y + s * 0.28} L${x - s},${y} L${x - s * 0.28},${y - s * 0.28} Z" fill="${c}"/>`;
    return head(id, rim, "#2c2470", "#080716") +
      `<g filter="url(#glow-${id})"><path d="M178,186 C224,190 236,150 214,122 C218,146 204,160 178,160 Z" fill="${rim}"/></g><path d="M186,180 C216,180 224,152 214,130" stroke="${star}" stroke-width="3" fill="none" opacity=".8"/>` +
      feet(rim, 102, 146) + hands(rim, 66, 194, 178) +
      screen(id, rim, "M132,98 C142,98 150,96 156,92 L184,50 L188,116 C194,128 194,140 192,150 L202,162 L186,168 C176,190 156,202 132,202 C108,202 88,190 78,168 L62,162 L72,150 C70,140 70,128 76,116 L80,50 L108,92 C114,96 122,98 132,98 Z") +
      `<g fill="${rim}" opacity=".45"><path d="M90,78 L104,98 L88,108 Z"/><path d="M174,78 L160,98 L176,108 Z"/></g>` +
      `<g filter="url(#glow-${id})" stroke="${star}" stroke-width="5" stroke-linecap="round"><path d="M80,50 L74,30"/><path d="M184,50 L190,30"/></g>` +
      `<g stroke="${star}" stroke-width="2" opacity=".75" fill="none"><path d="M92,124 L112,110 L132,118 L152,110 L172,124"/></g><g filter="url(#glow-${id})">${st(92, 124, 6)}${st(112, 110, 5)}${st(132, 118, 9)}${st(152, 110, 5)}${st(172, 124, 6)}</g>` +
      `<g stroke="${WHITE}" stroke-width="2.5" stroke-linecap="round" opacity=".7"><path d="M92,162 L74,158"/><path d="M93,170 L77,173"/><path d="M172,162 L190,158"/><path d="M171,170 L187,173"/></g>` +
      `<g filter="url(#glow-${id})">${st(40, 88, 8, "#fff")}${st(222, 74, 7)}${st(48, 200, 6)}${st(132, 54, 7, "#fff")}</g>` +
      `<path d="M98.0,150 Q108,132 124,146 Q112,156 98,150 Z" fill="#fff"/><path d="M166.0,150 Q156,132 140,146 Q152,156 166,150 Z" fill="#fff"/>` +
      `<path d="M120.0,168 Q126,176 132,168 Q138,176 144,168" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` + tail;
  },
  // Level 75. A falling meteor: a cracked rock full of lava, trailing three tongues of flame.
  meteorix: (id) => {
    const rim = "#FF5A2B", hot = "#FFB03D";
    return head(id, rim, "#6a1f0e", "#170706") +
      `<g filter="url(#glow-${id})"><path d="M92,120 C96,70 140,66 226,18 C206,54 206,66 230,62 C208,84 206,96 226,104 C200,112 194,130 182,160 Z" fill="${rim}"/><path d="M106,116 C116,82 150,82 206,40 C190,68 188,80 206,78 C190,92 186,108 176,140 Z" fill="${hot}"/><path d="M120,112 C132,94 152,94 182,66 C174,88 174,96 164,122 Z" fill="#FFE9A8"/></g>` +
      feet(rim, 98, 146) +
      screen(id, rim, "M98,96 L126,86 L156,92 L182,116 L190,150 L176,184 L146,204 L108,202 L80,180 L70,146 L78,114 Z") +
      `<g stroke="${hot}" stroke-width="4" fill="none" stroke-linejoin="round" stroke-linecap="round" filter="url(#glow-${id})"><path d="M99,100 L108,112 L102,120"/><path d="M181,120 L170,128 L176,140"/><path d="M82,176 L94,172 L98,182"/><path d="M148,200 L152,188 L164,186"/></g>` +
      `<g fill="${rim}" opacity=".35"><ellipse cx="132" cy="102" rx="10" ry="5"/><ellipse cx="88" cy="150" rx="5" ry="8"/><ellipse cx="124" cy="192" rx="9" ry="4"/></g>` +
      `<g fill="${hot}"><path d="M52,96 l8,-6 6,8 -8,7 Z"/><path d="M40,142 l6,-4 4,6 -6,5 Z"/><path d="M206,192 l8,-5 5,8 -8,6 Z"/><path d="M66,64 l5,-4 4,5 -5,4 Z"/></g>` +
      hands(rim, 60, 200, 176) +
      `<polygon points="98.0,130.0 124.0,138.0 122.0,152.0 104.0,150.0" fill="#fff"/><polygon points="140.0,138.0 166.0,130.0 160.0,150.0 142.0,152.0" fill="#fff"/>` +
      `<path d="M112.0,166 Q132,162 152,166 Q148,184 132,184 Q116,184 112,166 Z" fill="#fff"/>` + tail;
  },
  // Level 80 (Immortal). A thunderhead with horns of cloud, lightning for a crown and a bolt in its fist.
  tempestor: (id) => {
    const rim = "#5CC8FF", bolt = "#FFE45C";
    const bz = (x, y, s, r = 0) => `<path transform="translate(${x},${y}) rotate(${r}) scale(${s})" d="M6,-30 L-14,6 H0 L-8,32 L16,-8 H2 L12,-30 Z" fill="${bolt}"/>`;
    return head(id, rim, "#1c3f6b", "#070c18") +
      `<g stroke="${rim}" stroke-width="3" stroke-linecap="round" opacity=".45"><path d="M54,196 L46,220"/><path d="M76,206 L68,230"/><path d="M196,206 L188,230"/><path d="M218,194 L210,218"/></g>` +
      `<g filter="url(#glow-${id})">${bz(100, 62, 0.85, -18)}${bz(134, 48, 1.1, 0)}${bz(168, 62, 0.85, 18)}</g>` +
      feet(rim, 102, 146, 200) +
      screen(id, rim, "M62,176 C44,168 42,142 62,134 C54,112 74,94 94,102 C102,82 134,76 146,92 C164,82 190,94 188,118 C214,118 224,146 206,162 C212,186 188,200 170,192 C160,206 136,208 126,198 C112,208 86,204 82,190 C72,192 62,186 62,176 Z") +
      `<g stroke="#BDEBFF" stroke-width="4" fill="none" stroke-linecap="round" opacity=".55"><path d="M66,140 Q72,130 84,132"/><path d="M98,108 Q108,96 122,98"/><path d="M160,102 Q174,102 178,114"/><path d="M194,132 Q204,136 202,148"/></g>` +
      `<g filter="url(#glow-${id})">${bz(222, 150, 1.25, 14)}</g>` + hands(rim, 46, 218, 176) +
      `<polygon points="100.0,128.0 126.0,136.0 124.0,150.0 104.0,150.0" fill="#fff"/><polygon points="142.0,136.0 168.0,128.0 164.0,150.0 144.0,150.0" fill="#fff"/>` +
      `<path d="M118.0,166 Q136,174 150,160" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Level 85. A sun with six wings: rays all around, a floating halo and a calm, radiant face.
  solaraph: (id) => {
    const rim = "#FFB42E", pale = "#FFE58A";
    const ray = (i) => { const a = i * 22.5; const l = i % 2 ? 12 : 20; return `<path transform="rotate(${a} 132 142)" d="M126,82 L132,${82 - l} L138,82 Z" fill="${i % 2 ? pale : rim}"/>`; };
    const wing = (flip) => `<g transform="translate(132,0) scale(${flip ? -1 : 1},1)" stroke="${rim}" stroke-width="3" stroke-linejoin="round"><path d="M44,120 C70,84 96,62 122,56 C118,72 122,74 116,82 C120,86 112,94 106,98 C110,104 98,112 92,112 C84,122 64,132 48,138 Z" fill="#FFF7DC"/><path d="M50,142 C76,124 100,118 120,122 C112,130 116,136 106,138 C106,146 96,146 90,148 C82,154 62,158 50,156 Z" fill="${pale}"/><path d="M48,160 C70,156 90,164 102,178 C92,178 92,184 84,182 C80,188 60,182 46,174 Z" fill="${rim}"/></g>`;
    return head(id, rim, "#7a4310", "#190d05") +
      `<circle cx="132" cy="142" r="92" fill="${rim}" opacity=".12"/>` + wing(false) + wing(true) +
      `<g filter="url(#glow-${id})">${Array.from({ length: 16 }, (_, i) => ray(i)).join("")}</g>` +
      feet(rim, 104, 144, 194) +
      screen(id, rim, "M132,90 A52,52 0 1 1 131.9,90 Z") +
      `<path d="M96,120 Q106,104 122,99" stroke="#fff" stroke-width="4.5" fill="none" opacity=".35" stroke-linecap="round"/>` +
      `<g filter="url(#glow-${id})"><ellipse cx="132" cy="46" rx="36" ry="9" fill="none" stroke="${pale}" stroke-width="6"/></g>` +
      hands(rim, 70, 194, 186) +
      `<path d="M100.0,142 Q112,126 124,142" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M140.0,142 Q152,126 164,142" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>` +
      `<path d="M120.0,158 Q132,172 144.0,158" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Level 90 (Eternal). A total eclipse: a black moon over a burning corona, a hooded cloak and one diamond-ring flare.
  eclipsar: (id) => {
    const rim = "#FF7A4D", violet = "#B98CFF";
    const flames = Array.from({ length: 14 }, (_, i) => { const a = (i * 360) / 14, l = [26, 16, 34, 18][i % 4]; return `<path transform="rotate(${a.toFixed(1)} 132 126)" d="M118,58 C124,${58 - l * 0.5} 128,${58 - l * 0.6} 136,${58 - l} C134,${58 - l * 0.4} 142,${58 - l * 0.3} 146,60 Z"/>`; }).join("");
    return head(id, rim, "#3a1440", "#050308") +
      `<g filter="url(#glow-${id})" fill="${violet}" opacity=".7" transform="rotate(9 132 126)">${flames}</g><g filter="url(#glow-${id})" fill="${rim}">${flames}</g>` +
      `<circle cx="132" cy="126" r="66" fill="#FFC9A0"/>` +
      `<path d="M84,152 C62,176 56,200 60,220 L86,210 L104,222 L132,212 L160,222 L178,210 L204,220 C208,200 202,176 180,152 Z" fill="#1b0f2b" stroke="${violet}" stroke-width="5" stroke-linejoin="round"/>` +
      `<path d="M78,206 C80,190 86,176 96,166" stroke="${violet}" stroke-width="3" fill="none" opacity=".6" stroke-linecap="round"/><path d="M186,206 C184,190 178,176 168,166" stroke="${violet}" stroke-width="3" fill="none" opacity=".6" stroke-linecap="round"/>` +
      screen(id, rim, "M132,68 A60,60 0 1 1 131.9,68 Z") +
      `<path d="M92,164 A56,56 0 0 1 92,92" stroke="#FFC9A0" stroke-width="5" fill="none" stroke-linecap="round" opacity=".7"/>` +
      `<g filter="url(#glow-${id})"><path d="M178,54 L183,78 L206,84 L183,90 L178,114 L173,90 L150,84 L173,78 Z" fill="#fff"/></g>` +
      `<path d="M116,192 L132,186 L148,192 L132,206 Z" fill="${rim}" filter="url(#glow-${id})"/>` +
      hands(rim, 58, 206, 188) +
      `<path d="M98.0,120 L124,130 Q122,144 110,143 Q99,140 98,120 Z" fill="#fff"/><path d="M166.0,120 L140,130 Q142,144 154,143 Q165,140 166,120 Z" fill="#fff"/>` +
      `<path d="M118.0,160 Q134,166 146,154" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Level 95. A quasar: a floating diamond core, jets of light above and below and a bright disc spinning around it.
  quasarix: (id) => {
    const rim = "#C44DFF", cyan = "#4DF0FF";
    const disc = (front) => `<path d="M${front ? "22,150 A110,30 0 0 0 242,150" : "22,150 A110,30 0 0 1 242,150"}" transform="rotate(-12 132 150)" fill="none" stroke="${cyan}" stroke-width="${front ? 9 : 7}"${front ? ` filter="url(#glow-${id})"` : ' opacity=".45"'}/><path d="M${front ? "36,150 A96,22 0 0 0 228,150" : "36,150 A96,22 0 0 1 228,150"}" transform="rotate(-12 132 150)" fill="none" stroke="#FF9BEA" stroke-width="4" opacity="${front ? 1 : 0.4}"/>`;
    return head(id, rim, "#421468", "#080414") +
      `<g filter="url(#glow-${id})"><path d="M118,84 L132,4 L146,84 Z" fill="${cyan}"/><path d="M118,196 L132,252 L146,196 Z" fill="${cyan}"/></g><path d="M127,84 L132,20 L137,84 Z" fill="#fff"/><path d="M127,198 L132,238 L137,198 Z" fill="#fff"/>` +
      `<g fill="none" stroke="${rim}" stroke-width="3" opacity=".7"><ellipse cx="132" cy="58" rx="22" ry="6"/><ellipse cx="132" cy="38" rx="15" ry="4"/></g>` +
      disc(false) +
      screen(id, rim, "M132,74 L170,94 L190,136 L170,184 L132,208 L94,184 L74,136 L94,94 Z") +
      `<g stroke="${rim}" stroke-width="2.5" fill="none" opacity=".55"><path d="M96,97 L132,110 L168,97"/><path d="M132,78 V110"/><path d="M78,136 L96,97"/><path d="M186,136 L168,97"/></g>` +
      `<g fill="${cyan}" filter="url(#glow-${id})"><path d="M132,100 L139,110 L132,120 L125,110 Z"/></g>` +
      disc(true) + hands(rim, 48, 216, 128) +
      `<g fill="#fff"><circle cx="44" cy="70" r="3"/><circle cx="212" cy="58" r="2.5"/><circle cx="196" cy="212" r="3"/><circle cx="62" cy="214" r="2.5"/></g>` +
      `<rect x="102" y="128" width="22" height="16" rx="8" fill="#fff"/><rect x="140" y="128" width="22" height="16" rx="8" fill="#fff"/>` +
      `<path d="M121.0,156 Q132,164 143,156" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>` + tail;
  },
  // Level 100 (Infinite). Ruler of the sky: a prism rim, a crown of stars, a cape full of space and a galaxy scepter.
  cosmonarch: (id) => {
    const rim = "#7DF3EA", gold = "#FFE38A", pink = "#FF8BD8";
    const st = (x, y, s, c) => `<path d="M${x},${y - s} L${x + s * 0.28},${y - s * 0.28} L${x + s},${y} L${x + s * 0.28},${y + s * 0.28} L${x},${y + s} L${x - s * 0.28},${y + s * 0.28} L${x - s},${y} L${x - s * 0.28},${y - s * 0.28} Z" fill="${c}"/>`;
    const prism = `<linearGradient id="pr-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${rim}"/><stop offset=".4" stop-color="#A98BFF"/><stop offset=".7" stop-color="${pink}"/><stop offset="1" stop-color="${gold}"/></linearGradient><linearGradient id="cape-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5B2BB5"/><stop offset=".6" stop-color="#2A1A7B"/><stop offset="1" stop-color="#0E2A6B"/></linearGradient></defs>`;
    return head(id, rim, "#3b2a7a", "#07061a").replace("</defs>", prism) +
      `<g fill="none" filter="url(#glow-${id})"><circle cx="132" cy="122" r="98" stroke="url(#pr-${id})" stroke-width="4" stroke-dasharray="60 14 6 14" opacity=".8"/></g>` +
      `<path d="M92,112 C58,140 40,190 44,224 L70,214 L92,226 L132,214 L172,226 L194,214 L220,224 C224,190 206,140 172,112 Z" fill="url(#cape-${id})" stroke="url(#pr-${id})" stroke-width="5" stroke-linejoin="round"/>` +
      `<g fill="#fff"><circle cx="66" cy="182" r="2.5"/><circle cx="78" cy="204" r="2"/><circle cx="58" cy="206" r="1.8"/><circle cx="198" cy="180" r="2.5"/><circle cx="188" cy="204" r="2"/><circle cx="208" cy="204" r="1.8"/><circle cx="76" cy="160" r="1.8"/><circle cx="190" cy="158" r="1.8"/></g>` +
      feet(rim, 102, 146, 202) +
      `<rect x="212" y="96" width="8" height="118" rx="4" fill="${gold}" stroke="#9c6b10" stroke-width="2"/><g filter="url(#glow-${id})"><circle cx="216" cy="80" r="17" fill="#2A1A7B" stroke="${gold}" stroke-width="4"/><path d="M206,82 C208,70 224,68 226,78 C226,86 216,86 215,80" fill="none" stroke="${pink}" stroke-width="3.5" stroke-linecap="round"/></g><circle cx="215" cy="79" r="2.5" fill="#fff"/>` +
      `<path d="M100,104 H164 Q186,104 186,126 V160 Q186,190 132,208 Q78,190 78,160 V126 Q78,104 100,104 Z" fill="url(#face-${id})" stroke="url(#pr-${id})" stroke-width="8" stroke-linejoin="round" filter="url(#glow-${id})"/>` +
      `<path d="M88,100 L78,50 L104,74 L132,34 L160,74 L186,50 L176,100 Z" fill="${gold}" stroke="#9c6b10" stroke-width="3" stroke-linejoin="round"/><path d="M96,92 L91,66 L106,82 L132,48 L158,82 L173,66 L168,92 Z" fill="#fff" opacity=".28"/><rect x="84" y="92" width="96" height="14" rx="5" fill="#F0B93A" stroke="#9c6b10" stroke-width="3"/>` +
      `<g filter="url(#glow-${id})">${st(132, 32, 13, "#fff")}${st(78, 48, 8, rim)}${st(186, 48, 8, pink)}<path d="M132,66 L142,79 L132,92 L122,79 Z" fill="${pink}"/><circle cx="104" cy="99" r="4" fill="${rim}"/><circle cx="132" cy="99" r="4.5" fill="#fff"/><circle cx="160" cy="99" r="4" fill="${rim}"/></g>` +
      `<path d="M120,190 L132,182 L144,190 L132,198 Z" fill="url(#pr-${id})"/>` +
      hands(rim, 52, 216, 170) +
      `<rect x="100" y="130" width="24" height="18" rx="7" fill="#fff"/><rect x="140" y="130" width="24" height="18" rx="7" fill="#fff"/>` +
      `<path d="M118.0,164 Q132,176 146,164" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>` + tail;
  },
};

const only = process.argv.slice(2);
for (const [id, draw] of Object.entries(BOTS)) {
  if (only.length && !only.includes(id)) continue;
  writeFileSync(join(OUT, `cardbit-icon-${id}.svg`), draw(id));
  console.log("wrote", id);
}
