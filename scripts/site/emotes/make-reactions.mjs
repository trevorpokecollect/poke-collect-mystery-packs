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
  // latch-cut.webp is 344x360, drawn at x=42 y=44 w=172 h=180 in the 256 icon (scale .5). Arms are two pieces each
  // (shoulder block; elbow + cuff + hand) so they bend at the elbow.
  const img = (part) => {
    const f = join(ART, "parts", `${c.id}-${part}.webp`);
    if (!existsSync(f)) throw new Error(`missing ${f} (run latch-parts.py ${c.id})`);
    return `<image href="data:image/webp;base64,${readFileSync(f).toString("base64")}" x="42" y="44" width="172" height="180"/>`;
  };
  const P = (x, y) => [42 + x * 0.5, 44 + y * 0.5];
  return {
    defs: "",
    legL: img("legL"), legR: img("legR"), armL: img("armLu"), armR: img("armRu"), foreL: img("armLf"), foreR: img("armRf"), body: img("body"),
    baseFace: "", // the raster face stays until an expression covers it
    patch: true,
    pivot: { armL: P(76, 152), armR: P(268, 152), foreL: P(54, 180), foreR: P(290, 180), legL: P(122, 282), legR: P(232, 282), torso: [128, 186], ground: 224 },
    crown: 50, handLen: 70, counter: 0.1,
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
    legL: fl.m, legR: fr.m, armL: "", armR: "", foreL: hl.m, foreR: hr.m, body: inner, baseFace: face, patch: false,
    // hands swing on an arc around a point up and in from the hand (C-clamp hands have no arm)
    pivot: { armL: [hl.x + 22, hl.y - 22], armR: [hr.x - 22, hr.y - 22], foreL: [hl.x, hl.y - 4], foreR: [hr.x, hr.y - 4], legL: [fl.x + 8, fl.y], legR: [fr.x + 8, fr.y], torso: [c.face.cx, fl.y], ground },
    crown: c.face.crownY, handLen: 36, counter: 0.75,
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
// Built from moments: K(ms, {part: pose}, easing). Parts: root (whole bot, jumps), torso (squash/lean from the hips),
// armL/armR (shoulder; positive r raises the left arm out and up, the right arm mirrors), legL/legR (hips). Forearms
// (or vector hands) are derived: they counter-rotate so hands stay mostly upright, trail fast swings and overshoot
// (overlap and follow-through), so arms never move as stiff sticks.
const K = (t, parts, e = "io") => ({ t, parts, e });
const crouch = (k = 1) => ({ torso: { y: 5 * k, sx: 1 + .12 * k, sy: 1 - .14 * k }, legL: { y: 4 * k, sy: 1 - .1 * k }, legR: { y: 4 * k, sy: 1 - .1 * k } });
const stretch = (k = 1) => ({ torso: { y: -2 * k, sx: 1 - .08 * k, sy: 1 + .12 * k }, legL: { sy: 1 + .04 * k }, legR: { sy: 1 + .04 * k } });
const tuck = (k = 1) => ({ legL: { r: -9 * k, y: -6 * k, sy: 1 - .14 * k }, legR: { r: 9 * k, y: -6 * k, sy: 1 - .14 * k } });
const rest = () => ({ root: {}, torso: {}, legL: {}, legR: {} });
const arms = (l, r, o = {}) => ({ armL: { r: l, ...(o.l || {}) }, armR: { r: -r, ...(o.r || {}) } });
const M = (...ps) => Object.assign({}, ...ps); // later parts win

function reaction(tier) {
  switch (tier) {
    case "common": { // "meh": a breath in, a big slow shrug with a head tilt, then a sigh and slump back
      const D = 1950;
      return { D, face: { meh: [[180, D]] }, end: "meh", fx: "dots", keys: [
        K(0, M(rest(), arms(0, 0))),
        K(220, M(crouch(.35), arms(-5, -5)), "out"),
        K(540, M({ torso: { r: -6, y: -2, sy: 1.03, sx: .99 }, legL: {}, legR: {} }, arms(32, 32, { l: { y: -9 }, r: { y: -9 } })), "out"),
        K(680, arms(36, 36, { l: { y: -10 }, r: { y: -10 } }), "io"),
        K(1120, M({ torso: { r: -7, y: -2, sy: 1.02 } }, arms(30, 30, { l: { y: -8 }, r: { y: -8 } })), "io"),
        K(1380, M(crouch(.35), { torso: { r: 2, y: 3, sx: 1.05, sy: .94 } }, arms(-7, -7, { l: { y: 2 }, r: { y: 2 } })), "in"),
        K(1580, M({ torso: { r: -1 }, legL: {}, legR: {} }, arms(2, 2)), "out"),
        K(1850, M(rest(), arms(0, 0)), "io"),
      ] };
    }
    case "uncommon": { // "nice!": wind up, hop and punch the air, pump the fist, settle
      const D = 1850;
      return { D, face: { happy: [[160, D]] }, end: "happy", fx: "sparkles", keys: [
        K(0, M(rest(), arms(0, 0))),
        K(170, M(crouch(.7), arms(-8, -22)), "out"),
        K(340, M(stretch(.7), { root: { y: -14 } }, arms(26, 168, { r: { y: -4 } })), "out"),
        K(480, M({ root: {} }, stretch(.2)), "in"),
        K(560, M(crouch(.55), arms(20, 150)), "out"),
        K(680, M({ torso: { r: 3, sy: .98 }, legL: {}, legR: {} }, arms(16, 124)), "io"),
        K(800, M({ torso: { r: -2 } }, arms(18, 170)), "io"),
        K(920, M({ torso: { r: 3, sy: .98 } }, arms(14, 128)), "io"),
        K(1040, M({ torso: {} }, arms(16, 170)), "io"),
        K(1450, arms(4, 12), "io"),
        K(1780, M(rest(), arms(0, 0)), "out"),
      ] };
    }
    case "rare": { // "yay!": crouch with arms back, spring up, tuck at the top, land with weight, happy wiggle
      const D = 2050;
      return { D, face: { happy: [[0, 220]], cheer: [[220, D]] }, end: "cheer", fx: "burst", keys: [
        K(0, M(rest(), arms(0, 0))),
        K(230, M(crouch(1), arms(-24, -24)), "out"),
        K(370, M(stretch(1), { root: { y: -12 } }, arms(118, 118)), "out"),
        K(530, M({ root: { y: -40 }, torso: { sx: .97, sy: 1.04 } }, tuck(1), arms(162, 162)), "out"),
        K(650, M({ root: { y: -37 } }, tuck(.8)), "io"),
        K(800, M({ root: {}, torso: { sx: .96, sy: 1.05 }, legL: {}, legR: {} }), "in"),
        K(870, M(crouch(1.1), arms(128, 128)), "out"),
        K(1000, M(stretch(.3), arms(166, 166)), "out"),
        K(1120, M({ torso: {}, legL: {}, legR: {} }, arms(156, 156)), "io"),
        K(1270, M({ torso: { r: 5 } }, arms(146, 172)), "io"),
        K(1420, M({ torso: { r: -5 } }, arms(172, 146)), "io"),
        K(1560, M({ torso: { r: 2 } }, arms(160, 160)), "io"),
        K(1850, M({ torso: {} }, arms(0, 0)), "io"),
        K(2000, rest(), "out"),
      ] };
    }
    case "epic": { // "whoa!": flinch, startle (stretch, arms fly out, eyes pop), then excited hops with alternating pumps
      const D = 2350;
      return { D, face: { wow: [[100, 820]], cheer: [[820, D]] }, end: "cheer", fx: "bang", keys: [
        K(0, M(rest(), arms(0, 0))),
        K(100, M(crouch(.5), arms(-8, -8)), "out"),
        K(240, M(stretch(1.3), { root: { y: -16 } }, arms(102, 102, { l: { y: -4 }, r: { y: -4 } })), "out"),
        K(410, M({ root: {} }, crouch(.6), arms(90, 90)), "in"),
        K(540, M({ torso: {}, legL: {}, legR: {} }), "out"),
        K(720, arms(86, 86), "io"),
        K(880, M(crouch(.8), arms(28, 28)), "io"),
        K(1030, M(stretch(.6), { root: { y: -24 } }, arms(168, 48)), "out"),
        K(1170, M({ root: {} }, crouch(.7), arms(60, 60)), "in"),
        K(1320, M(stretch(.6), { root: { y: -24 } }, arms(48, 168)), "out"),
        K(1460, M({ root: {} }, crouch(.7), arms(70, 70)), "in"),
        K(1600, M({ torso: {}, legL: {}, legR: {} }, arms(150, 150)), "out"),
        K(1950, arms(0, 0), "io"),
        K(2250, rest(), "out"),
      ] };
    }
    case "legendary": case "mythic": { // "LEGEND": rise, deep wind-up, huge jump in a V with star eyes, heavy landing, victory dance
      const D = 3150, d0 = 1420, beat = 300;
      const dance = [];
      for (let i = 0; i < 4; i++) {
        const s = i % 2 ? -1 : 1, t = d0 + i * beat;
        dance.push(K(t, M({ root: { y: -9 }, torso: { r: 8 * s, x: 4 * s, sx: .98, sy: 1.03 } }, s > 0 ? arms(168, 56) : arms(56, 168),
          s > 0 ? { legL: { y: -9, sy: .9, r: -4 }, legR: {} } : { legR: { y: -9, sy: .9, r: 4 }, legL: {} }), "out"));
        dance.push(K(t + beat / 2, M({ root: {}, torso: { r: 3 * s, sx: 1.04, sy: .96 }, legL: {}, legR: {} }), "in"));
      }
      return { D, face: { happy: [[0, 150]], wow: [[150, 560]], star: [[560, D]] }, end: "star", fx: "confetti", keys: [
        K(0, M(rest(), arms(0, 0))),
        K(160, M(stretch(.25), arms(10, 10)), "out"),
        K(420, M(crouch(1.5), arms(-36, -36)), "io"),
        K(570, M(stretch(1.4), { root: { y: -22 } }, arms(140, 140)), "out"),
        K(770, M({ root: { y: -62 }, torso: { sx: .97, sy: 1.04 } }, tuck(1.3), arms(166, 166)), "out"),
        K(930, M({ root: { y: -59 } }, tuck(1.1)), "io"),
        K(1090, M({ root: {}, torso: { sx: .95, sy: 1.06 }, legL: {}, legR: {} }), "in"),
        K(1160, M(crouch(1.4), arms(132, 132)), "out"),
        K(1320, M(stretch(.35), arms(160, 160)), "out"),
        ...dance,
        K(d0 + 4 * beat + 120, M({ torso: { r: 0, x: 0 } }, arms(150, 150)), "io"),
        K(D - 250, M(rest(), arms(0, 0)), "io"),
      ] };
    }
  }
}
// Moments -> one track per part (only the moments that pose that part).
function tracks(R, rig) {
  const out = {};
  for (const k of R.keys) for (const [part, pose] of Object.entries(k.parts)) (out[part] ||= []).push([k.t, pose, k.e]);
  for (const side of ["L", "R"]) {
    const arm = out["arm" + side] || [[0, {}]], sgn = side === "L" ? 1 : -1, f = [];
    for (let i = 0; i < arm.length; i++) {
      const [t, p] = arm[i], r = p.r || 0, base = -rig.counter * r, prev = i ? arm[i - 1] : null;
      const d = prev ? Math.max(-50, Math.min(50, r - (prev[1].r || 0))) : 0, next = arm[i + 1]?.[0] ?? Infinity;
      if (prev && Math.abs(d) > 20 && t - prev[0] > 120) f.push([prev[0] + (t - prev[0]) * .55, { r: -rig.counter * ((prev[1].r || 0) + r) / 2 - d * .45 }, "io"]);
      f.push([t, { r: base + (Math.abs(d) > 20 ? d * .18 : 0) }, "out"]);
      if (Math.abs(d) > 20 && t + 170 < next - 60) f.push([t + 170, { r: base }, "io"]);
    }
    f.sort((a, b) => a[0] - b[0]);
    out["fore" + side] = f.filter((k, i) => !i || k[0] - f[i - 1][0] >= 40);
  }
  return out;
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
  const TR = tracks(R, rig);
  const faces = faceSet(c, tier);
  const css = [];
  const part = (name, inner, pv) => {
    const track = TR[name] || [[0, {}], [D, {}]];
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
    part("torso", part("armL", rig.armL + part("foreL", rig.foreL, pv.foreL), pv.armL) + part("armR", rig.armR + part("foreR", rig.foreR, pv.foreR), pv.armR) + rig.body +
      `<g class="face f-base" style="animation-name:f-base">${rig.baseFace}</g>` + faceG.join("") + blinkG, pv.torso), [c.face.cx, pv.ground]);
  const style = `
.p{transform-box:view-box;animation-duration:${D}ms;animation-fill-mode:both;animation-iteration-count:1}
.root{animation-name:rootR}.legL{animation-name:legLR}.legR{animation-name:legRR}.foreL{animation-name:foreLR}.foreR{animation-name:foreRR}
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
