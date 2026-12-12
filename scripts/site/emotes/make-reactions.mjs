// BitBot pack-opening reactions (Trevor, Dec 12 2026). The opening shows the member's BitBot beside the tier label
// when a card is revealed. Trevor: earlier versions were "too static ... just adding shakes", so every reaction here is
// a rigged character animation: the BitBot is split into legs, arms (hands), torso and face, and each part has its
// own keyframes (anticipation, squash and stretch, overlap, follow-through) plus face changes and tier effects.
//   node scripts/site/emotes/make-reactions.mjs [characterId ...]
// Writes public/site/img/reactions/<id>-<common|uncommon|rare|epic|legendary|mythic>.svg: self-contained animated SVGs
// (CSS keyframes, no scripts). Each plays its reaction once, then loops a calm idle (breathing, blinks). Reduced
// motion shows the reaction's end pose, still.
// Rigs: vector BitBots are taken apart from their starter icon (make-bitbots.mjs markup: hand groups, feet rects,
// face marks from characters.mjs `strip`). Raster Latches use parts cut by latch-parts.py.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { CHARACTERS } from "./characters.mjs";

const SRC = "public/site/assets";
const ART = "scripts/site/emotes/art";
const OUT = "public/site/img/reactions";
const IDLE = 2600; // ms, idle loop after the reaction
const TIERS = {
  common: "#f4f7ff", uncommon: "#62e987", rare: "#538fff", epic: "#b47aff", legendary: "#ff9b3c", mythic: "#ff2bd6",
};
const VIEW = { x: -44, y: -56, w: 344, h: 300 }; // room for jumps, raised arms and effects around the 256 icon

// ---------- rigs ----------
function rasterRig(c) {
  // latch-cut.webp is 344x360, drawn at x=42 y=44 w=172 h=180 in the 256 icon (scale .5).
  const img = (part) => {
    const f = join(ART, "parts", `${c.id}-${part}.webp`);
    if (!existsSync(f)) throw new Error(`missing ${f} (run latch-parts.py ${c.id})`);
    return `<image href="data:image/webp;base64,${readFileSync(f).toString("base64")}" x="42" y="44" width="172" height="180"/>`;
  };
  const P = (x, y) => [42 + x * 0.5, 44 + y * 0.5];
  return {
    defs: "",
    legL: img("legL"), legR: img("legR"), armL: img("armL"), armR: img("armR"), body: img("body"),
    baseFace: "", // the raster face stays until an expression covers it
    patch: true,
    pivot: { armL: P(80, 150), armR: P(264, 150), legL: P(122, 282), legR: P(232, 282), torso: [128, 186], ground: 224 },
    crown: 50, handLen: 70, arms: true,
  };
}

function vectorRig(c) {
  let svg = readFileSync(join(SRC, c.base), "utf8").replace(/<metadata>[\s\S]*?<\/metadata>/g, "");
  const defs = (svg.match(/<defs>([\s\S]*?)<\/defs>/) || ["", ""])[1].replace(/<clipPath[\s\S]*?<\/clipPath>/g, "");
  const open = svg.match(/<g clip-path="[^"]*">/)[0];
  let inner = svg.slice(svg.indexOf(open) + open.length, svg.lastIndexOf("</g>"));
  inner = inner.replace(/<rect width="256" height="256"[^>]*\/>/g, "").replace(/<ellipse[^>]*fill="#000"[^>]*\/>/g, "");
  // hands: <g transform="translate(x,y) scale(+-1,1)"> ... </g> (no nested groups inside)
  const hands = [];
  inner = inner.replace(/<g transform="translate\(([\d.]+),([\d.]+)\) scale\((-?1),1\)">(?:(?!<\/?g[\s>]).)*<\/g>/g, (m, x, y, s) => { hands.push({ m, x: +x, y: +y, flip: s === "-1" }); return ""; });
  // feet: three rects per foot, starting with the dark ankle (width 16 height 14)
  const feet = [];
  inner = inner.replace(/<rect x="([\d.]+)" y="([\d.]+)" width="16" height="14" fill="#2a2e36"\/><rect[^>]*\/><rect[^>]*\/>/g, (m, x, y) => { feet.push({ m, x: +x, y: +y }); return ""; });
  if (hands.length !== 2 || feet.length !== 2) throw new Error(`${c.id}: rig needs 2 hands and 2 feet (got ${hands.length}/${feet.length})`);
  // starter face marks
  let face = "";
  for (const s of c.strip || []) {
    const i = inner.indexOf("<" + s); if (i < 0) continue;
    const j = inner.indexOf(">", i) + 1; face += inner.slice(i, j); inner = inner.slice(0, i) + inner.slice(j);
  }
  hands.sort((a, b) => a.x - b.x); feet.sort((a, b) => a.x - b.x);
  const [hl, hr] = hands, [fl, fr] = feet;
  const ground = fl.y + 25;
  return {
    defs,
    legL: fl.m, legR: fr.m, armL: hl.m, armR: hr.m, body: inner, baseFace: face, patch: false,
    // hands swing on an arc around a point up and in from the hand (C-clamp hands have no arm)
    pivot: { armL: [hl.x + 22, hl.y - 22], armR: [hr.x - 22, hr.y - 22], legL: [fl.x + 8, fl.y], legR: [fr.x + 8, fr.y], torso: [c.face.cx, fl.y], ground },
    crown: c.face.crownY, handLen: 36, arms: false,
  };
}

// ---------- faces (the emote look: white marks on the dark screen) ----------
const S = (d, w = 6) => `<path d="${d}" stroke="#fff" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
function faceSet(c, tier) {
  const { cx, eyeY: y, dx, eyeW: w, mouthY: m } = c.face, L = cx - dx, R = cx + dx;
  const star = (x) => `<polygon transform="translate(${x},${y}) scale(${w / 19})" points="0,-11 3,-3.5 11,-3.5 4.5,1.5 7,10 0,5 -7,10 -4.5,1.5 -11,-3.5 -3,-3.5" fill="#FFD24D" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>`;
  const open = `<path d="M${cx - 13},${m - 3} H${cx + 13} Q${cx + 13},${m + 15} ${cx},${m + 15} Q${cx - 13},${m + 15} ${cx - 13},${m - 3} Z" fill="#3a0d1c" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/><path d="M${cx - 6},${m + 10} Q${cx},${m + 4} ${cx + 6},${m + 10} Q${cx},${m + 14} ${cx - 6},${m + 10} Z" fill="#FF6F91"/>`;
  return {
    // meh: flat lids looking to the side, wavy mouth
    meh: `<rect x="${L - w / 2}" y="${y - 3}" width="${w}" height="${w * .55}" rx="3" fill="#fff"/><rect x="${R - w / 2}" y="${y - 3}" width="${w}" height="${w * .55}" rx="3" fill="#fff"/>` +
      S(`M${L - w / 2 - 2},${y - 5} H${L + w / 2 + 2} M${R - w / 2 - 2},${y - 5} H${R + w / 2 + 2}`, 4) +
      S(`M${cx - 9},${m + 3} q3,-3 6,0 t6,0 t5,-1`, 3.5),
    happy: S(`M${L - 10},${y + 5} L${L},${y - 6} L${L + 10},${y + 5} M${R - 10},${y + 5} L${R},${y - 6} L${R + 10},${y + 5}`) +
      S(`M${cx - 9},${m} Q${cx},${m + 9} ${cx + 9},${m}`, 3.5),
    cheer: S(`M${L - 10},${y + 5} L${L},${y - 6} L${L + 10},${y + 5} M${R - 10},${y + 5} L${R},${y - 6} L${R + 10},${y + 5}`) + open,
    wow: `<circle cx="${L}" cy="${y}" r="${w / 2 + 2}" fill="#fff"/><circle cx="${R}" cy="${y}" r="${w / 2 + 2}" fill="#fff"/><circle cx="${L}" cy="${y + 1}" r="3" fill="#141820"/><circle cx="${R}" cy="${y + 1}" r="3" fill="#141820"/>` +
      `<ellipse cx="${cx}" cy="${m + 4}" rx="6" ry="8" fill="#141820" stroke="#fff" stroke-width="3.5"/>`,
    star: star(L) + star(R) + open,
    blink: S(`M${L - w / 2},${y + 1} H${L + w / 2} M${R - w / 2},${y + 1} H${R + w / 2}`, 5),
  };
}
const patchRect = (c) => { const p = c.face.patch; return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="8" fill="url(#patch-g)" filter="url(#patch-f)"/>`; };
const PATCH_DEFS = `<linearGradient id="patch-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#35373d"/><stop offset="1" stop-color="#25292e"/></linearGradient><filter id="patch-f" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.6"/></filter>`;

// ---------- keyframes ----------
// A track is a list of [ms, pose, easing-into-next]. Poses: {x, y, r, sx, sy} (px, deg). One CSS animation per part.
const T = (p = {}) => `translate(${(p.x || 0).toFixed(1)}px,${(p.y || 0).toFixed(1)}px) rotate(${(p.r || 0).toFixed(1)}deg) scale(${(p.sx ?? 1).toFixed(3)},${(p.sy ?? 1).toFixed(3)})`;
const EASE = { in: "cubic-bezier(.55,0,.85,.35)", out: "cubic-bezier(.15,.65,.35,1)", io: "cubic-bezier(.45,0,.25,1)", snap: "cubic-bezier(.2,1.4,.4,1)", lin: "linear" };
function keyframes(name, track, dur) {
  const fr = [], last = track[track.length - 1];
  if (track[0][0] !== 0) track = [[0, {}, "io"], ...track];
  for (let i = 0; i < track.length; i++) {
    const [ms, pose, e] = track[i];
    fr.push(`${(Math.min(ms, dur) / dur * 100).toFixed(2)}%{transform:${T(pose)};animation-timing-function:${EASE[e || "io"] || e}}`);
  }
  if (last[0] < dur) fr.push(`100%{transform:${T(last[1])}}`);
  return `@keyframes ${name}{${fr.join("")}}`;
}
// opacity windows for faces: list of [fromMs, toMs]
function windows(name, wins, dur) {
  const fr = ["0%{opacity:0}"];
  for (const [a, b] of wins) { fr.push(`${(a / dur * 100).toFixed(2)}%{opacity:1}`); if (b < dur) fr.push(`${(b / dur * 100).toFixed(2)}%{opacity:0}`); }
  return `@keyframes ${name}{${fr.join("")}}`;
}

// ---------- the reactions ----------
// Arms: positive r raises the left arm out and up; the right arm mirrors (negative). Vector hands use the same
// angles on their short arc. Torso poses squash from the feet; root moves the whole bot (jumps).
const mirror = (track) => track.map(([t, p, e]) => [t, { ...p, r: -(p.r || 0), x: -(p.x || 0) }, e]);
function reaction(tier) {
  switch (tier) {
    case "common": { // "meh": a slow shrug, head tilt, side-eye, little sigh
      const D = 1700;
      return {
        D, face: { meh: [[160, D]] }, end: "meh", fx: "dots",
        torso: [[0, {}], [160, { sx: 1.03, sy: .96 }, "out"], [420, { r: -5, sy: 1.02, sx: .99 }, "io"], [1000, { r: -6, sy: 1.02 }, "io"], [1250, { r: 2, sx: 1.03, sy: .97 }, "io"], [1550, { r: 0 }, "out"]],
        armL: [[0, {}], [180, { r: -6, y: 2 }, "out"], [440, { r: 38, y: -7 }, "snap"], [1000, { r: 34, y: -6 }, "io"], [1300, { r: -4, y: 1 }, "io"], [1600, {}, "out"]],
        armR: [[0, {}], [220, { r: 6, y: 2 }, "out"], [480, { r: -38, y: -7 }, "snap"], [1020, { r: -34, y: -6 }, "io"], [1320, { r: 4, y: 1 }, "io"], [1620, {}, "out"]],
        root: [[0, {}], [D, {}]], legL: [[0, {}], [D, {}]], legR: [[0, {}], [D, {}]],
      };
    }
    case "uncommon": { // "nice": crouch, pop up, fist pump with the right arm, happy nod
      const D = 1650;
      return {
        D, face: { happy: [[140, D]] }, end: "happy", fx: "sparkles",
        root: [[0, {}], [140, {}], [330, { y: -10 }, "out"], [480, {}, "in"], [D, {}]],
        torso: [[0, {}], [140, { sx: 1.08, sy: .9 }, "out"], [300, { sx: .95, sy: 1.07 }, "out"], [480, { sx: 1.07, sy: .93 }, "in"], [600, { sx: .99, sy: 1.01 }, "out"],
          [800, { r: 4, sy: .97 }, "io"], [960, { r: -1 }, "io"], [1120, { r: 3, sy: .98 }, "io"], [1300, {}, "out"]],
        armL: [[0, {}], [140, { r: -8 }, "out"], [420, { r: 22 }, "out"], [800, { r: 16 }, "io"], [1250, {}, "io"]],
        armR: [[0, {}], [140, { r: 14 }, "out"], [380, { r: -150 }, "snap"], [560, { r: -128 }, "io"], [720, { r: -152 }, "io"], [880, { r: -130 }, "io"], [1040, { r: -150 }, "io"], [1400, { r: -6 }, "io"], [1600, {}, "out"]],
        legL: [[0, {}], [D, {}]], legR: [[0, {}], [D, {}]],
      };
    }
    case "rare": { // "yay": anticipation, jump with both arms up, legs tuck, squash landing, happy wiggle
      const D = 1900;
      const armL = [[0, {}], [160, { r: -18 }, "out"], [360, { r: 150 }, "snap"], [700, { r: 142 }, "io"], [780, { r: 128 }, "out"], [960, { r: 152 }, "io"], [1150, { r: 140 }, "io"], [1350, { r: 152 }, "io"], [1700, { r: 0 }, "io"]];
      return {
        D, face: { happy: [[0, 150]], cheer: [[150, D]] }, end: "cheer", fx: "burst",
        root: [[0, {}], [200, {}], [470, { y: -34 }, "out"], [640, { y: -34 }, "in"], [760, {}, "in"], [D, {}]],
        torso: [[0, {}], [200, { sx: 1.13, sy: .85 }, "out"], [330, { sx: .9, sy: 1.12 }, "out"], [560, { sx: .98, sy: 1.03 }, "io"], [760, { sx: 1.0, sy: 1.0 }, "in"],
          [830, { sx: 1.14, sy: .86 }, "out"], [960, { sx: .96, sy: 1.04 }, "out"], [1080, {}, "io"], [1250, { r: 4 }, "io"], [1450, { r: -4 }, "io"], [1650, {}, "io"]],
        armL, armR: mirror(armL),
        legL: [[0, {}], [260, {}], [420, { r: 16, y: -6 }, "out"], [640, { r: 10, y: -4 }, "io"], [760, {}, "in"], [D, {}]],
        legR: [[0, {}], [260, {}], [420, { r: -16, y: -6 }, "out"], [640, { r: -10, y: -4 }, "io"], [760, {}, "in"], [D, {}]],
      };
    }
    case "epic": { // "whoa!": startle (stretch, arms fly out, eyes pop), then two excited hops with alternating pumps
      const D = 2200;
      return {
        D, face: { wow: [[90, 820]], cheer: [[820, D]] }, end: "cheer", fx: "bang",
        root: [[0, {}], [90, {}], [200, { y: -12 }, "out"], [380, {}, "in"], [900, {}], [1060, { y: -20 }, "out"], [1220, {}, "in"], [1320, {}], [1480, { y: -20 }, "out"], [1640, {}, "in"], [D, {}]],
        torso: [[0, {}], [90, { sx: 1.08, sy: .9 }, "out"], [210, { sx: .86, sy: 1.18 }, "out"], [380, { sx: 1.06, sy: .94 }, "in"], [520, { sx: .97, sy: 1.04 }, "out"], [700, {}, "io"],
          [900, { sx: 1.1, sy: .88 }, "out"], [1060, { sx: .94, sy: 1.08 }, "out"], [1220, { sx: 1.1, sy: .9 }, "in"], [1320, { sx: 1.08, sy: .9 }],
          [1480, { sx: .94, sy: 1.08 }, "out"], [1640, { sx: 1.1, sy: .9 }, "in"], [1800, { sx: .98, sy: 1.02 }, "out"], [1950, {}, "io"]],
        armL: [[0, {}], [90, { r: -10 }, "out"], [230, { r: 95, y: -4 }, "snap"], [700, { r: 88, y: -3 }, "io"], [900, { r: 20 }, "io"], [1060, { r: 155 }, "snap"], [1240, { r: 30 }, "io"],
          [1480, { r: 155 }, "snap"], [1660, { r: 40 }, "io"], [1900, { r: 0 }, "io"]],
        armR: [[0, {}], [90, { r: 10 }, "out"], [230, { r: -95, y: -4 }, "snap"], [700, { r: -88, y: -3 }, "io"], [900, { r: -20 }, "io"], [1060, { r: -40 }, "io"], [1240, { r: -155 }, "snap"],
          [1480, { r: -30 }, "io"], [1660, { r: -155 }, "snap"], [1900, { r: 0 }, "io"]],
        legL: [[0, {}], [1000, {}], [1100, { r: 12, y: -4 }, "out"], [1220, {}, "in"], [1420, {}], [1520, { r: 12, y: -4 }, "out"], [1640, {}, "in"], [D, {}]],
        legR: [[0, {}], [1000, {}], [1100, { r: -12, y: -4 }, "out"], [1220, {}, "in"], [1420, {}], [1520, { r: -12, y: -4 }, "out"], [1640, {}, "in"], [D, {}]],
      };
    }
    case "legendary": case "mythic": { // "LEGEND": deep wind-up, huge jump with arms in a V and star eyes, then a victory dance
      const D = 2900, beat = 280, d0 = 1000;
      const dance = (sideL) => Array.from({ length: 6 }, (_, i) => [d0 + i * beat, i % 2 === (sideL ? 0 : 1) ? { r: sideL ? 160 : -160 } : { r: sideL ? 60 : -60 }, "snap"]);
      return {
        D, face: { happy: [[0, 120]], wow: [[120, 330]], star: [[330, D]] }, end: "star", fx: "confetti",
        root: [[0, {}], [280, {}], [560, { y: -52 }, "out"], [720, { y: -52 }, "io"], [880, {}, "in"],
          ...Array.from({ length: 6 }, (_, i) => [d0 + i * beat + beat / 2, { y: i % 2 ? -6 : -10 }, "out"]).flatMap((k, i) => [k, [d0 + (i + 1) * beat, {}, "in"]]), [D, {}]],
        torso: [[0, {}], [120, { sx: .96, sy: 1.04 }, "out"], [280, { sx: 1.18, sy: .8 }, "out"], [400, { sx: .86, sy: 1.18 }, "out"], [640, { sx: .98, sy: 1.04 }, "io"], [880, { sx: 1, sy: 1 }, "in"],
          [950, { sx: 1.16, sy: .84 }, "out"],
          ...Array.from({ length: 6 }, (_, i) => [d0 + i * beat + 60, { r: i % 2 ? -7 : 7, sx: 1.02, sy: .98 }, "io"]), [d0 + 6 * beat + 160, {}, "io"]],
        armL: [[0, {}], [280, { r: -30 }, "out"], [430, { r: 158 }, "snap"], [880, { r: 150 }, "io"], ...dance(true), [d0 + 6 * beat + 300, { r: 0 }, "io"]],
        armR: [[0, {}], [280, { r: 30 }, "out"], [430, { r: -158 }, "snap"], [880, { r: -150 }, "io"], ...dance(false), [d0 + 6 * beat + 300, { r: 0 }, "io"]],
        legL: [[0, {}], [330, {}], [480, { r: 20, y: -8 }, "out"], [760, { r: 14, y: -6 }, "io"], [880, {}, "in"],
          ...Array.from({ length: 6 }, (_, i) => [d0 + i * beat + beat / 2, i % 2 ? {} : { y: -9, r: 6 }, "out"]).flatMap((k, i) => [k, [d0 + (i + 1) * beat, {}, "in"]]), [D, {}]],
        legR: [[0, {}], [330, {}], [480, { r: -20, y: -8 }, "out"], [760, { r: -14, y: -6 }, "io"], [880, {}, "in"],
          ...Array.from({ length: 6 }, (_, i) => [d0 + i * beat + beat / 2, i % 2 ? { y: -9, r: -6 } : {}, "out"]).flatMap((k, i) => [k, [d0 + (i + 1) * beat, {}, "in"]]), [D, {}]],
      };
    }
  }
}

// ---------- effects ----------
const sparkle = (fill, s = 1) => `<polygon transform="scale(${s})" points="0,-10 2.4,-2.4 10,0 2.4,2.4 0,10 -2.4,2.4 -10,0 -2.4,-2.4" fill="${fill}"/>`;
function effects(kind, rig, col, D, c) {
  const top = rig.crown, cx = c.face.cx, css = [], out = [];
  const pop = (i, x, y, dx, dy, t0, life, inner, rot = 0) => {
    css.push(`@keyframes fx${i}{0%,${(t0 / D * 100).toFixed(2)}%{transform:translate(${x}px,${y}px) scale(0) rotate(0deg);opacity:0}${((t0 + life * .25) / D * 100).toFixed(2)}%{opacity:1}${((t0 + life) / D * 100).toFixed(2)}%,100%{transform:translate(${x + dx}px,${y + dy}px) scale(1) rotate(${rot}deg);opacity:0}}`);
    out.push(`<g class="fx" style="animation-name:fx${i}">${inner}</g>`);
  };
  if (kind === "dots") { // thought dots: . .. ...
    [0, 1, 2].forEach((k) => {
      css.push(`@keyframes fx${k}{0%,${((420 + k * 160) / D * 100).toFixed(2)}%{opacity:0;transform:translate(${cx + 52 + k * 13}px,${top - 10 - k * 8}px) scale(.2)}${((520 + k * 160) / D * 100).toFixed(2)}%{opacity:1;transform:translate(${cx + 52 + k * 13}px,${top - 10 - k * 8}px) scale(1)}${(1350 / D * 100).toFixed(2)}%{opacity:1;transform:translate(${cx + 52 + k * 13}px,${top - 14 - k * 8}px) scale(1)}${(1550 / D * 100).toFixed(2)}%,100%{opacity:0;transform:translate(${cx + 52 + k * 13}px,${top - 18 - k * 8}px) scale(.6)}}`);
      out.push(`<g class="fx" style="animation-name:fx${k}"><circle r="${3.5 + k}" fill="#dfe6f2"/></g>`);
    });
  }
  if (kind === "sparkles") { // a few twinkles off the raised fist
    const hx = rig.pivot.armR[0] + 10, hy = rig.pivot.armR[1] - rig.handLen;
    [[-14, -16], [16, -8], [4, -26], [22, -24]].forEach(([dx, dy], k) => pop(k, hx, hy, dx, dy, 380 + k * 90, 650, sparkle(k % 2 ? "#fff" : col, .8 + (k % 2) * .2), 90));
  }
  if (kind === "burst" || kind === "bang" || kind === "confetti") {
    const n = kind === "confetti" ? 16 : kind === "bang" ? 10 : 9, t0 = kind === "confetti" ? 470 : kind === "bang" ? 200 : 780;
    const oy = kind === "rare" ? rig.pivot.ground : kind === "burst" ? rig.pivot.ground - 8 : top + 40;
    for (let k = 0; k < n; k++) {
      const a = kind === "burst" ? Math.PI + (k / (n - 1)) * Math.PI : (k / n) * Math.PI * 2 - Math.PI / 2;
      const dist = (kind === "confetti" ? 120 : kind === "bang" ? 86 : 70) * (.8 + (k % 3) * .12);
      const shape = kind === "confetti" && k % 3 === 1
        ? `<rect x="-3" y="-5" width="6" height="10" rx="1.5" fill="${[col, "#FFD24D", "#fff", "#45e3ec"][k % 4]}"/>`
        : sparkle(k % 2 ? "#fff" : col, kind === "burst" ? .7 : .9);
      pop(k, cx, oy, Math.cos(a) * dist, Math.sin(a) * dist * (kind === "burst" ? .6 : 1), t0 + (k % 3) * 40, kind === "confetti" ? 1100 : 700, shape, (k % 2 ? 1 : -1) * 220);
    }
    if (kind === "bang") { // a "!" over the head during the startle
      css.push(`@keyframes fxb{0%,${(90 / D * 100).toFixed(2)}%{opacity:0;transform:translate(${cx + 30}px,${top - 12}px) scale(.2) rotate(-20deg)}${(220 / D * 100).toFixed(2)}%{opacity:1;transform:translate(${cx + 30}px,${top - 22}px) scale(1.15) rotate(8deg)}${(360 / D * 100).toFixed(2)}%{transform:translate(${cx + 30}px,${top - 20}px) scale(1) rotate(0deg)}${(760 / D * 100).toFixed(2)}%{opacity:1}${(880 / D * 100).toFixed(2)}%,100%{opacity:0;transform:translate(${cx + 30}px,${top - 30}px) scale(.8)}}`);
      out.push(`<g class="fx" style="animation-name:fxb"><path d="M-4,-22 H4 L2.5,2 H-2.5 Z" fill="${col}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cy="9" r="4" fill="${col}" stroke="#fff" stroke-width="2"/></g>`);
    }
    if (kind === "confetti") { // a ring of light on landing + a glow behind the bot
      css.push(`@keyframes fxr{0%,${(860 / D * 100).toFixed(2)}%{opacity:0;transform:translate(${cx}px,${rig.pivot.ground}px) scale(.3,.12)}${(900 / D * 100).toFixed(2)}%{opacity:.9}${(1400 / D * 100).toFixed(2)}%,100%{opacity:0;transform:translate(${cx}px,${rig.pivot.ground}px) scale(1.6,.5)}}`);
      out.push(`<g class="fx" style="animation-name:fxr"><ellipse rx="70" ry="70" fill="none" stroke="${col}" stroke-width="5"/></g>`);
    }
  }
  return { css: css.join("\n"), svg: out.join("") };
}

// ---------- build ----------
function build(c, tier) {
  const rig = c.raster ? rasterRig(c) : vectorRig(c);
  const R = reaction(tier), D = R.D, col = TIERS[tier];
  const faces = faceSet(c, tier);
  const css = [];
  const part = (name, inner, pv) => {
    const track = R[name] || [[0, {}], [D, {}]];
    css.push(keyframes(`${name}R`, track, D));
    const endPose = track[track.length - 1][1];
    return `<g class="p ${name}" style="transform-origin:${pv[0]}px ${pv[1]}px;--end:${T(endPose)}">${inner}</g>`;
  };
  // idle loop: breathing torso, slight arm sway, blink near the end of each loop
  css.push(`@keyframes torsoI{0%,100%{transform:${T({})}}50%{transform:${T({ sx: 1.015, sy: .985 })}}}`);
  css.push(`@keyframes armLI{0%,100%{transform:${T({})}}50%{transform:${T({ r: 4 })}}}`);
  css.push(`@keyframes armRI{0%,100%{transform:${T({})}}50%{transform:${T({ r: -4 })}}}`);
  css.push(`@keyframes blinkI{0%,88%,96%,100%{opacity:0}89%,95%{opacity:1}}@keyframes eyesI{0%,88%,96%,100%{opacity:1}89%,95%{opacity:0}}`);
  // faces: each expression shows in its windows; the end face stays (and blinks in the idle)
  const faceG = [];
  for (const [name, wins] of Object.entries(R.face)) {
    css.push(windows(`f-${name}`, wins, D));
    const isEnd = name === R.end;
    faceG.push(`<g class="face f-${name}${isEnd ? " end" : ""}" style="animation-name:f-${name}${isEnd ? ",eyesI" : ""}">${rig.patch ? patchRect(c) : ""}${faces[name]}</g>`);
  }
  // the starter face shows whenever no expression does (only before the first one here)
  const firstAt = Math.min(...Object.values(R.face).flat().map((w) => w[0]));
  css.push(`@keyframes f-base{0%,${(firstAt / D * 100).toFixed(2)}%{opacity:1}${((firstAt + 1) / D * 100).toFixed(2)}%,100%{opacity:0}}`);
  const blinkG = `<g class="face blink" style="animation-name:blinkI">${rig.patch ? patchRect(c) : ""}${faces.blink}</g>`;
  const fx = effects(R.fx, rig, col, D, c);
  const pv = rig.pivot;
  const body = part("root", part("legL", rig.legL, pv.legL) + part("legR", rig.legR, pv.legR) +
    part("torso", part("armL", rig.armL, pv.armL) + part("armR", rig.armR, pv.armR) + rig.body +
      `<g class="face f-base" style="animation-name:f-base">${rig.baseFace}</g>` + faceG.join("") + blinkG, pv.torso), [c.face.cx, pv.ground]);
  const style = `
.p{transform-box:view-box;animation-duration:${D}ms;animation-fill-mode:both;animation-iteration-count:1}
.root{animation-name:rootR}.legL{animation-name:legLR}.legR{animation-name:legRR}
.torso{animation-name:torsoR,torsoI;animation-duration:${D}ms,${IDLE}ms;animation-delay:0ms,${D}ms;animation-iteration-count:1,infinite;animation-timing-function:ease,ease-in-out;animation-fill-mode:both,none}
.armL{animation-name:armLR,armLI;animation-duration:${D}ms,${IDLE}ms;animation-delay:0ms,${D}ms;animation-iteration-count:1,infinite;animation-timing-function:ease,ease-in-out;animation-fill-mode:both,none}
.armR{animation-name:armRR,armRI;animation-duration:${D}ms,${IDLE}ms;animation-delay:0ms,${D}ms;animation-iteration-count:1,infinite;animation-timing-function:ease,ease-in-out;animation-fill-mode:both,none}
.face{opacity:0;animation-duration:${D}ms;animation-fill-mode:both;animation-timing-function:steps(1,end)}
.face.end{animation-duration:${D}ms,${IDLE}ms;animation-delay:0ms,${D}ms;animation-iteration-count:1,infinite;animation-fill-mode:both,none}
.face.blink{animation-duration:${IDLE}ms;animation-delay:${D}ms;animation-iteration-count:infinite;animation-fill-mode:none}
.fx{opacity:0;animation-duration:${D}ms;animation-fill-mode:both;animation-timing-function:ease-out}
${css.join("\n")}
${fx.css}
@media (prefers-reduced-motion:reduce){.p{animation:none!important;transform:var(--end)}.face{animation:none!important;opacity:0}.face.end{opacity:1}.fx{animation:none!important;opacity:0}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" role="img" aria-label="${c.name} reacts"><style>${style}</style>
<defs>${rig.defs}${rig.patch ? PATCH_DEFS : ""}</defs>
${body}
${fx.svg}
</svg>
`;
}

mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
let n = 0;
for (const c of CHARACTERS) {
  if (only.length && !only.includes(c.id)) continue;
  for (const tier of Object.keys(TIERS)) { writeFileSync(join(OUT, `${c.id}-${tier}.svg`), build(c, tier)); n++; }
  console.log("wrote", c.id);
}
console.log(n, "reactions");
