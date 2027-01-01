// Kitbash, the Build-A-BitBot event's BitBot (Trevor, Jan 1 2027), in the 20 parts collectors add one a day. Drawn in code
// like every other BitBot (Trevor, Dec 11 2026), in the same 256 frame as the icons: dark screen body, neon rims, white
// hands and sneakers, here in mismatched colors because it's put together from spare parts.
// Paint order is ART order (back to front); `n` is the order parts are earned.

const W = "#e7eaef", D = "#20252e";
const CY = "#35E1FF", OR = "#FF9D3D", VI = "#A98BFF", GR = "#5CF2A0", PK = "#FF6FB5", YE = "#FFD45C";
const glow = ` filter="url(#kb-glow)"`;

/** box: the part's own corner of the frame (x y w h), for its tile. */
export type Part = { n: number; name: string; box: string; art: string };

const gear = (cx: number, cy: number, out: number, inn: number, teeth: number) => {
  const step = (Math.PI * 2) / teeth, w = step * 0.22, pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    for (const [t, r] of [[a - step / 2 + w, inn], [a - w, out], [a + w, out], [a + step / 2 - w, inn]] as const) pts.push(`${(cx + r * Math.cos(t)).toFixed(1)},${(cy + r * Math.sin(t)).toFixed(1)}`);
  }
  return `M${pts.join(" L")} Z`;
};
const shoe = (x: number, c: string) => `<path d="M${x},228 V220 Q${x},213 ${x + 8},213 H${x + 24} Q${x + 34},214 ${x + 36},228 Z" fill="${W}"/><rect x="${x - 1}" y="226" width="38" height="7" rx="3.5" fill="${c}"/><path d="M${x + 13},217 h9 M${x + 13},221 h9" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
const hand = (x: number, y: number, flip: boolean, c: string) => `<g transform="translate(${x},${y}) scale(${flip ? -1 : 1},1)"><rect x="-11" y="-15" width="22" height="17" rx="5" fill="${W}"/><rect x="-11" y="-5" width="22" height="6" fill="${c}"/><path d="M-11,6 a11,11 0 1,0 22,0" stroke="${W}" stroke-width="8" fill="none" stroke-linecap="round"/></g>`;

const ART: Part[] = [
  { n: 6, name: "Battery Pack", box: "62 70 140 110", art: `<rect x="66" y="92" width="132" height="76" rx="14" fill="#3a2f66" stroke="${VI}" stroke-width="5"/><g fill="${VI}"><rect x="70" y="102" width="6" height="12" rx="2"/><rect x="70" y="120" width="6" height="12" rx="2"/><rect x="188" y="102" width="6" height="12" rx="2"/><rect x="188" y="120" width="6" height="12" rx="2"/></g><rect x="104" y="80" width="18" height="14" rx="4" fill="${VI}"/><rect x="142" y="80" width="18" height="14" rx="4" fill="${VI}"/>` },
  { n: 3, name: "Spring Leg", box: "90 184 44 40", art: `<path d="M104,190 L122,194 L104,199 L122,204 L104,209 L122,214" stroke="${YE}" stroke-width="5" fill="none" stroke-linejoin="round" stroke-linecap="round"/>` },
  { n: 4, name: "Piston Leg", box: "132 184 44 40", art: `<rect x="145" y="188" width="18" height="15" rx="3" fill="${OR}"/><rect x="149" y="200" width="10" height="16" fill="#aab4c2"/><rect x="146" y="206" width="16" height="4" rx="2" fill="#5d6675"/>` },
  { n: 1, name: "Left Sneaker", box: "86 206 50 34", art: shoe(93, CY) },
  { n: 2, name: "Right Sneaker", box: "132 206 50 34", art: shoe(138, PK) },
  { n: 11, name: "Cable Arm", box: "40 116 52 64", art: `<path d="M84,134 C60,128 48,140 60,150 C70,158 50,160 54,170" stroke="${GR}" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M84,134 C60,128 48,140 60,150 C70,158 50,160 54,170" stroke="#0d3a25" stroke-width="2.5" stroke-dasharray="3 6" fill="none"/>` },
  { n: 12, name: "Robot Arm", box: "176 112 60 56", art: `<path d="M182,142 L214,152 L224,130" stroke="#8b96a6" stroke-width="10" fill="none" stroke-linejoin="round" stroke-linecap="round"/><circle cx="214" cy="152" r="8" fill="${OR}"/><circle cx="214" cy="152" r="3" fill="${D}"/>` },
  { n: 5, name: "Hip Plate", box: "86 176 92 24", art: `<rect x="92" y="180" width="80" height="14" rx="6" fill="#8b96a6"/><rect x="92" y="188" width="80" height="6" rx="3" fill="#5d6675"/><g fill="${D}"><circle cx="102" cy="185" r="2.5"/><circle cx="162" cy="185" r="2.5"/></g>` },
  { n: 7, name: "Lower Shell", box: "74 140 116 50", art: `<path d="M82,148 H182 V172 Q182,184 170,184 H94 Q82,184 82,172 Z" fill="#33251a" stroke="${OR}" stroke-width="6" stroke-linejoin="round"${glow}/>` },
  { n: 8, name: "Upper Shell", box: "72 66 120 90", art: `<path d="M98,76 H166 Q184,76 184,94 V150 H80 V94 Q80,76 98,76 Z" fill="url(#kb-face)" stroke="${CY}" stroke-width="7" stroke-linejoin="round"${glow}/><g fill="${CY}"><circle cx="91" cy="87" r="2.5"/><circle cx="173" cy="87" r="2.5"/></g>` },
  { n: 9, name: "Screen", box: "84 84 96 64", art: `<rect x="92" y="92" width="80" height="48" rx="10" fill="#071a20" stroke="#2a6473" stroke-width="3"/><path d="M100,98 H122 L108,132 H100 Z" fill="#fff" opacity=".07"/>` },
  { n: 10, name: "Control Panel", box: "88 150 88 32", art: `<circle cx="102" cy="166" r="7.5" fill="${YE}"/><path d="M102,166 L106,161" stroke="${D}" stroke-width="2.5" stroke-linecap="round"/><g><rect x="118" y="160" width="10" height="12" rx="2" fill="${GR}"/><rect x="131" y="160" width="10" height="12" rx="2" fill="${PK}"/><rect x="144" y="160" width="10" height="12" rx="2" fill="${VI}"/></g><path d="M161,160 v12 M166,160 v12" stroke="${W}" stroke-width="2.5" stroke-linecap="round"/>` },
  { n: 15, name: "Trusty Wrench", box: "200 38 54 100", art: `<g transform="translate(13 6) rotate(8 212 100)"><rect x="206" y="62" width="12" height="62" rx="5" fill="#aab4c2"/><rect x="210" y="70" width="4" height="40" rx="2" fill="#7b8595"/><path d="M205,40 L205,52 L212,57 L219,52 L219,40 Q229,46 228,56 Q226,69 212,70 Q198,69 196,56 Q195,46 205,40 Z" fill="#c6ced9" stroke="#7b8595" stroke-width="2"/></g>` },
  { n: 13, name: "Left Hand", box: "34 158 42 44", art: hand(54, 182, false, GR) },
  { n: 14, name: "Right Hand", box: "201 104 46 42", art: hand(224, 124, true, OR) },
  { n: 16, name: "Gear Ear", box: "50 86 44 44", art: `<path d="${gear(72, 108, 17, 12, 8)}" fill="${YE}"${glow}/><circle cx="72" cy="108" r="5.5" fill="${D}"/>` },
  { n: 17, name: "Dish Ear", box: "178 76 34 40", art: `<path d="M183,102 h8" stroke="#8b96a6" stroke-width="6"/><path d="M204,80 Q184,90 188,108 Q199,115 204,80 Z" fill="${W}"/><path d="M196,95 L206,92" stroke="${PK}" stroke-width="3" stroke-linecap="round"/><circle cx="207" cy="92" r="3.5" fill="${PK}"${glow}/>` },
  { n: 18, name: "Bent Antenna", box: "106 18 54 60", art: `<path d="M126,74 V60 L140,50 L130,38" stroke="${W}" stroke-width="5" fill="none" stroke-linejoin="round" stroke-linecap="round"/><rect x="116" y="68" width="20" height="9" rx="3" fill="#8b96a6"/><circle cx="130" cy="33" r="8.5" fill="${GR}"${glow}/>` },
  { n: 19, name: "Odd Eyes", box: "98 96 68 34", art: `<circle cx="115" cy="112" r="10" fill="#fff"/><rect x="139" y="104" width="20" height="16" rx="4" fill="#fff"/>` },
  { n: 20, name: "Spark of Life", box: "108 118 48 26", art: `<path d="M120,127 Q133,138 146,125" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>` },
];
/** The 20 parts in the order they're earned: 1 to 5 legs, 6 to 10 body, 11 to 15 arms, 16 to 20 head. */
export const PARTS: readonly Part[] = [...ART].sort((a, b) => a.n - b.n);
export const PART_COUNT = PARTS.length;
export const BOT_NAME = "Kitbash";
export const SECTIONS = ["Legs", "Body", "Arms", "Head"] as const;

const DEFS = `<defs><linearGradient id="kb-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b303b"/><stop offset="1" stop-color="#17191f"/></linearGradient><filter id="kb-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;

/** The whole BitBot with `have` parts on. The rest show as blueprint outlines; the next one is brighter. `drop` lands. */
export function botSvg(have: number, opts: { drop?: number | null; next?: boolean } = {}) {
  const cls = (n: number) => (n > have ? (n === have + 1 && opts.next !== false ? "kb-p off next" : "kb-p off") : n === opts.drop ? "kb-p drop" : "kb-p");
  return `<svg class="kb-bot${have >= PART_COUNT ? " alive" : ""}" viewBox="30 14 224 228" aria-hidden="true">${DEFS}<ellipse cx="132" cy="234" rx="66" ry="7" fill="#000" opacity=".35"/><g class="kb-all">${ART.map((p) => `<g class="${cls(p.n)}">${p.art}</g>`).join("")}</g></svg>`;
}
/** One part alone, for its tile. Shares the whole drawing's gradients, so it needs botSvg on the same page. */
export const partSvg = (p: Part, off: boolean) => `<svg viewBox="${p.box}" aria-hidden="true"><g class="kb-p${off ? " off" : ""}">${p.art}</g></svg>`;
/** A finished Kitbash as its own picture file (ribbon, promo tile, notices). */
export const kitbashFile = () => botSvg(PART_COUNT).replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="228" `);
