/* Cardbit site: live 3D Booster Mystery Box (Trevor, Dec 8 2026: "It's better to do a real 3D box anyway for the
   animation to look better"). A true cube with a lift-off cap lid, built in three.js so the corners, lid and logos
   always line up. The faces are drawn at runtime from the LIVE brand files (header lockup, B emblem, Outfit 800).
   The five stored packs rise out of the open box as 3D cards showing each pack's real product picture.

   Source of public/site/js/cardbit-site-box3d.js. Rebuild after editing (three pinned so the output is repeatable):
     npm i --no-save three@0.187.0 esbuild@0.25
     npx esbuild scripts/site/box3d/box3d.src.js --bundle --minify --format=iife --target=es2020 \
       --legal-comments=none --outfile=public/site/js/cardbit-site-box3d.js
   three.js is MIT licensed (c) 2010-2026 three.js authors. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, BoxGeometry, PlaneGeometry, MeshPhysicalMaterial,
  MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, NeutralToneMapping, AmbientLight,
  DirectionalLight, PointLight, Color, AdditiveBlending, Vector3, DoubleSide, PMREMGenerator, BackSide,
  OrthographicCamera, ShaderMaterial, CustomBlending, ZeroFactor, SrcAlphaFactor, AddEquation,
} from 'three';

const CY = '#45e3ec';
// The box's light: edges, their glow, the seam grid and the lamps. A box can bring its own (Madness Box, Dec 27 2026).
const GLOW = { main: CY, edge: '#8ff6ff', core: '#bff9ff', grid: '#c8fbff', ambient: 0x6aa9b0, fill: 0x9fdfff, rim: 0x45e3ec, lamp: 0x7ff8ff, room: 0x0d2a30, panels: [0x9ff8ff, 0x6fdce6] };
const W = 1, H = 1;                       // the cube
const PACK_W = .4, PACK_H = .66;
// A tin, an Elite Trainer Box or a collection is wider than a pack or a card: it gets a wider place in the row, so a big
// hit isn't the smallest thing on the screen (Monday Madness, Dec 29 2026). Packs, cards and slabs keep theirs.
const placeW = (iw, ih) => iw / ih > .74 ? Math.min(PACK_W * 1.45, Math.max(PACK_W, PACK_H * iw / ih)) : PACK_W;

const loadImg = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.decoding = 'async'; i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function tex(c) { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; }

function baseFace(c, seed) {
  const w = c.width, h = c.height, g = c.getContext('2d');
  // bright teal foil (reads clearly on the dark stage), like the live pack wrappers
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#1a8796'); gr.addColorStop(.45, '#0d4f5a'); gr.addColorStop(1, '#082f37');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  let s = seed * 9301; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  // diagonal foil streaks
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) { const x = rnd() * w * 1.4 - w * .2, bw = w * (.04 + rnd() * .1); const sg = g.createLinearGradient(x - bw, 0, x + bw, 0); sg.addColorStop(0, 'rgba(120,250,255,0)'); sg.addColorStop(.5, `rgba(150,250,255,${.1 + rnd() * .12})`); sg.addColorStop(1, 'rgba(120,250,255,0)'); g.fillStyle = sg; g.save(); g.translate(x, h / 2); g.rotate(-.5); g.fillRect(-bw, -h, bw * 2, h * 2); g.restore(); }
  g.restore();
  // faint angular facets
  g.globalAlpha = .08;
  for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#bffcff' : '#001418'; g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y); g.lineTo(x + (rnd() - .3) * w * .9, y + (rnd() - .5) * h * .5); g.lineTo(x + (rnd() - .5) * w * .6, y + rnd() * h * .7); g.closePath(); g.fill(); }
  g.globalAlpha = 1;
  // edge vignette so the glowing edges pop
  const vg = g.createRadialGradient(w / 2, h / 2, w * .3, w / 2, h / 2, w * .75); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,10,14,.45)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(160,250,255,.55)'; g.lineWidth = Math.max(2, w * .004); g.strokeRect(w * .045, h * .045, w * .91, h * .91);
  return g;
}
function circuits(g, w, h, flip) {
  g.save(); if (flip) { g.translate(w, 0); g.scale(-1, 1); }
  const k = w / 1024; g.strokeStyle = CY; g.fillStyle = CY; g.lineWidth = 5 * k; g.shadowColor = CY; g.shadowBlur = 14 * k;
  const path = pts => { g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.stroke(); const e = pts[pts.length - 1]; g.beginPath(); g.arc(e[0], e[1], 9 * k, 0, 7); g.fill(); };
  path([[w * .04, h * .78], [w * .16, h * .78], [w * .24, h * .86], [w * .38, h * .86]]);
  path([[w * .04, h * .84], [w * .12, h * .84], [w * .18, h * .92]]);
  path([[w * .96, h * .2], [w * .86, h * .2], [w * .8, h * .12], [w * .66, h * .12]]);
  g.restore();
}
function frontTex(R, lockup) {
  const w = R, h = R, c = cnv(w, h), g = baseFace(c, 3); circuits(g, w, h, false);
  const k = w / 1024, cx = w / 2;
  if (lockup) {
    // the live header lockup, big and crisp (a dark soft shadow keeps the white wordmark readable on the foil)
    const lw = 720 * k, lh = lw * lockup.height / lockup.width, ly = 255 * k;
    g.save(); g.shadowColor = 'rgba(0,12,16,.85)'; g.shadowBlur = 28 * k; g.shadowOffsetY = 6 * k; g.drawImage(lockup, cx - lw / 2, ly - lh / 2, lw, lh); g.restore();
    g.drawImage(lockup, cx - lw / 2, ly - lh / 2, lw, lh);
  }
  g.save(); g.translate(cx, 545 * k); g.transform(1, 0, -.22, 1, 0, 0);
  g.font = `800 ${215 * k}px Outfit, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const tw = g.measureText('BOOSTER').width, sc = Math.min(1, 880 * k / tw); g.scale(sc, 1);
  g.lineJoin = 'round'; g.lineWidth = 26 * k; g.strokeStyle = '#032027'; g.strokeText('BOOSTER', 0, 0);
  g.shadowColor = '#45e3ec'; g.shadowBlur = 40 * k; g.lineWidth = 9 * k; g.strokeStyle = '#45e3ec'; g.strokeText('BOOSTER', 0, 0); g.shadowBlur = 0;
  const cg = g.createLinearGradient(0, -95 * k, 0, 95 * k); cg.addColorStop(0, '#ffffff'); cg.addColorStop(.55, '#ffffff'); cg.addColorStop(1, '#bff7ff');
  g.fillStyle = cg; g.fillText('BOOSTER', 0, 0); g.restore();
  g.save(); g.translate(cx, 735 * k); const bw = 680 * k, bh = 104 * k;
  g.shadowColor = CY; g.shadowBlur = 30 * k; g.fillStyle = CY;
  g.beginPath(); g.moveTo(-bw / 2 + 30 * k, -bh / 2); g.lineTo(bw / 2 + 30 * k, -bh / 2); g.lineTo(bw / 2 - 30 * k, bh / 2); g.lineTo(-bw / 2 - 30 * k, bh / 2); g.closePath(); g.fill();
  g.shadowBlur = 0; g.fillStyle = '#04161a'; g.font = `800 ${80 * k}px Outfit, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.transform(1, 0, -.18, 1, 0, 0); g.fillText('MYSTERY BOX', 0, 4 * k); g.restore();
  return tex(c);
}
function sideTex(R, seed, flip) { const c = cnv(R, R), g = baseFace(c, seed); circuits(g, R, R, flip); return tex(c); }
function lidTopTex(R, emblem) {
  const c = cnv(R, R), g = baseFace(c, 7);
  g.strokeStyle = 'rgba(69,227,236,.5)'; g.lineWidth = 4 * R / 1024; g.strokeRect(R * .12, R * .12, R * .76, R * .76);
  if (emblem) { const eh = R * .37, ew = eh * emblem.width / emblem.height; g.drawImage(emblem, R / 2 - ew / 2, R / 2 - eh / 2, ew, eh); }
  return tex(c);
}
function plainTex(seed) { const c = cnv(512, 128); baseFace(c, seed); return tex(c); }
function insideTex() { const c = cnv(256, 256), g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#06262c'); gr.addColorStop(1, '#020c0f'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return tex(c); }
function haloTex() {
  const c = cnv(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new CanvasTexture(c);
}

// Builds the sealed digital cube: each face is a grid of tiles (so light can break through the seams and the cube can
// burst apart), a bright core inside that only shows through the seams, and glowing edges.
const N = 6; // tiles per face edge
async function buildBox({ lockupUrl, emblemUrl, frontUrl, sideUrl, res = 1024, light }) {
  const L = { ...GLOW, ...light };
  try { await document.fonts?.load?.('800 100px Outfit'); } catch {}
  const [lockup, emblem, frontImg, sideImg] = await Promise.all([loadImg(lockupUrl), loadImg(emblemUrl), loadImg(frontUrl), loadImg(sideUrl)]);
  let emb = emblem;
  if (lockup && !emblem) { // the emblem is the left part of the lockup (up to the first fully clear column)
    const c = cnv(lockup.width, lockup.height), g = c.getContext('2d'); g.drawImage(lockup, 0, 0);
    try { const d = g.getImageData(0, 0, c.width, c.height).data; let cut = 0;
      for (let x = 20; x < c.width * .4 && !cut; x++) { let any = false; for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 20) { any = true; break; } if (!any) cut = x; }
      if (cut) { const e = cnv(cut, c.height); e.getContext('2d').drawImage(lockup, 0, 0); emb = e; } } catch {}
  }
  // self-lit a little (emissive = the face art) so the box stays bright on the dark stage, with a foil sheen
  const mat = map => new MeshPhysicalMaterial({ map, emissiveMap: map, emissive: new Color(0xffffff), emissiveIntensity: .3, roughness: .38, metalness: .15, clearcoat: 1, clearcoatRoughness: .08, side: DoubleSide });
  const edgeMat = new MeshBasicMaterial({ color: new Color(L.edge), toneMapped: false, transparent: true });
  const haloMat = new MeshBasicMaterial({ color: new Color(L.main), transparent: true, opacity: .22, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo2 = haloMat.clone(); halo2.opacity = .08;
  const coreMat = new MeshBasicMaterial({ color: new Color(L.core), toneMapped: false, transparent: true, opacity: 1, blending: AdditiveBlending, depthWrite: false });
  const cube = new Group(), tiles = [], edgeGroup = new Group();
  // Face art: the designed panels (img/booster-box/face-*.webp, made in ChatGPT in the Booster wrapper's style with
  // the live lockup pasted in) when they load; otherwise faces drawn here.
  const art = im => { const t = new CanvasTexture(im); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; };
  const mirror = im => { const c = cnv(im.naturalWidth || im.width, im.naturalHeight || im.height), g = c.getContext('2d'); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(im, 0, 0); return c; };
  const topArt = im => { const R = Math.min(1024, im.naturalWidth || im.width), c = cnv(R, R), g = c.getContext('2d'); g.drawImage(im, 0, 0, R, R);
    g.fillStyle = 'rgba(0,10,30,.35)'; g.fillRect(0, 0, R, R);
    if (emb) { const eh = R * .4, ew = eh * (emb.width / emb.height); g.save(); g.shadowColor = '#45e3ec'; g.shadowBlur = R * .05; g.drawImage(emb, R / 2 - ew / 2, R / 2 - eh / 2, ew, eh); g.restore(); }
    return c; };
  const sideA = sideImg && art(sideImg), sideB = sideImg && art(mirror(sideImg));
  const faces = [
    { map: frontImg ? art(frontImg) : frontTex(res >= 1024 ? 2048 : res, lockup), n: [0, 0, 1] },
    { map: sideA || sideTex(res, 2, true), n: [1, 0, 0] },
    { map: sideB || sideTex(res / 2, 4, false), n: [-1, 0, 0] },
    { map: sideB || sideTex(res / 2, 5, true), n: [0, 0, -1] },
    { map: sideImg ? art(topArt(sideImg)) : lidTopTex(res, emb), n: [0, 1, 0] },
    { map: sideA || plainTex(9), n: [0, -1, 0] },
  ];
  const ts = W / N;
  for (const f of faces) {
    const m = mat(f.map), nrm = new Vector3(...f.n);
    // orientation: a plane facing +z, rotated to the face normal
    const holder = new Group(); holder.lookAt(nrm); holder.position.copy(nrm).multiplyScalar(W / 2); holder.position.y += H / 2;
    for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) {
      const geo = new PlaneGeometry(ts, ts), uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (ix + uv.getX(k)) / N, (iy + uv.getY(k)) / N);
      const t = new Mesh(geo, m); t.position.set(-W / 2 + ts * (ix + .5), -H / 2 + ts * (iy + .5), 0);
      holder.add(t);
      tiles.push({ m: t, holder, home: t.position.clone(), n: nrm, u: (ix + .5) / N - .5, v: (iy + .5) / N - .5, seed: Math.random() });
    }
    cube.add(holder);
  }
  const core = new Mesh(new BoxGeometry(W * .97, H * .97, W * .97), coreMat); core.position.y = H / 2; cube.add(core);
  // the digital grid: glowing lines along every tile seam. They light up as the box charges, and on the break the
  // grid flies outward and fades while the tiles dissolve in a wave (Trevor 2026-12-08: "I like the way that the box
  // explodes with the digital lines")
  const gridMat = new MeshBasicMaterial({ color: new Color(L.grid), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide });
  const gridGlow = new MeshBasicMaterial({ color: new Color(L.main), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide });
  const grid = new Group(); grid.position.y = H / 2; cube.add(grid);
  {
    const strip = (len, wd) => new PlaneGeometry(len, wd);
    for (const f of faces) {
      const nrm = new Vector3(...f.n), holder = new Group(); holder.lookAt(nrm); holder.position.copy(nrm).multiplyScalar(W / 2 + .003);
      for (let i = 1; i < N; i++) {
        const o = -W / 2 + ts * i;
        for (const [mm, wd] of [[gridMat, .006], [gridGlow, .026]]) {
          const a = new Mesh(strip(W, wd), mm); a.position.set(0, o, 0); holder.add(a);
          const b = new Mesh(strip(wd, W), mm); b.position.set(o, 0, 0); holder.add(b);
        }
      }
      grid.add(holder);
    }
  }
  { const r = .0055, w = W + .004, h = H + .004, d = W + .004;
    const add = (len, axis, x, y, z) => {
      for (const [mm, rr] of [[edgeMat, r], [haloMat, r * 2.6], [halo2, r * 5.5]]) {
        const geo = axis === 'x' ? new BoxGeometry(len + rr * 2, rr * 2, rr * 2) : axis === 'y' ? new BoxGeometry(rr * 2, len + rr * 2, rr * 2) : new BoxGeometry(rr * 2, rr * 2, len + rr * 2);
        const m = new Mesh(geo, mm); m.position.set(x, y, z); m.userData.edge = mm === edgeMat ? 1 : 2; edgeGroup.add(m);
      }
    };
    for (const sy of [0, h]) { add(w, 'x', 0, sy, d / 2); add(w, 'x', 0, sy, -d / 2); add(d, 'z', w / 2, sy, 0); add(d, 'z', -w / 2, sy, 0); }
    for (const sx of [-w / 2, w / 2]) for (const sz of [-d / 2, d / 2]) add(h, 'y', sx, h / 2, sz);
  }
  cube.add(edgeGroup);
  // crack: 0 = solid, 1 = seams wide open; burst: 0..1 tiles fly out, spin and shrink away
  function pose(crack = 0, burst = 0) {
    const gap = 1 - crack * .12;
    for (const t of tiles) {
      // a wave from the middle of each face outward: each tile lifts off a hair and shrinks into a point of light
      const d = Math.hypot(t.u, t.v) * .9 + t.seed * .12;
      const b = Math.max(0, Math.min(1, (burst * 1.5 - d) / .4));
      t.m.position.set(t.home.x * (1 + b * .12), t.home.y * (1 + b * .12), crack * .004 * Math.sin(t.seed * 40) + b * .1);
      t.m.rotation.set(0, 0, 0);
      t.m.scale.setScalar(Math.max(.001, gap * (1 - b)));
    }
    const gb = Math.min(1, burst * 1.25);
    grid.scale.setScalar(1 + gb * gb * .9);
    gridMat.opacity = Math.min(1, crack * 1.2) * .9 * Math.pow(1 - gb, 1.4);
    gridGlow.opacity = Math.min(1, crack * 1.2) * .35 * Math.pow(1 - gb, 1.4);
    grid.visible = gridMat.opacity > .003;
    edgeMat.opacity = 1 - Math.min(1, burst * 1.6);
    edgeGroup.scale.setScalar(1 + gb * gb * .9); edgeGroup.position.y = -(H / 2) * gb * gb * .9;
    edgeGroup.visible = burst < .62;
    core.visible = burst < .6; core.scale.setScalar(1 + burst * .4);
  }
  pose(0, 0);
  return { cube, tiles, core, coreMat, edgeMat, haloMat, halo2, pose };
}

function addLights(scene, renderer, light, envIntensity = .55) {
  const L = { ...GLOW, ...light };
  // a soft studio environment for the clearcoat reflections (no extra files to load)
  try {
    const env = new Scene(); env.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial({ color: L.room, side: BackSide })));
    const panel = (c, x, y, z, s) => { const m = new Mesh(new PlaneGeometry(s, s), new MeshBasicMaterial({ color: c, side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
    panel(0xffffff, -3, 4, 3, 3); panel(L.panels[0], 4, 1, -2, 2.5); panel(L.panels[1], 0, 4.8, 0, 3);
    const pm = new PMREMGenerator(renderer); scene.environment = pm.fromScene(env, .04).texture; scene.environmentIntensity = envIntensity; pm.dispose();
  } catch {}
  // real lighting: a strong key from the front-left above (lit front, left and top), a weak cool fill so the right
  // side falls into shade, and a rim in the box's own light from behind
  scene.add(new AmbientLight(L.ambient, .5));
  const key = new DirectionalLight(0xffffff, 3.6); key.position.set(-2.4, 3.2, 3); scene.add(key);
  const fill = new DirectionalLight(L.fill, .35); fill.position.set(3, .5, 1); scene.add(fill);
  const rim = new DirectionalLight(L.rim, 2.5); rim.position.set(3, 1.5, -2); scene.add(rim);
  const glow = new PointLight(L.lamp, 0, 3, 1.2); glow.position.set(0, .75, 0); scene.add(glow);
  return glow;
}

const CAM_DIR = new Vector3(1.25, 2.1 - .55, 4.9).normalize(); // camera direction from the box (mostly front on, from above)

// Live stage renderer used by the box cinematic.
async function create(opts = {}) {
  const canvas = cnv(2, 2);
  // Lite (iPhone/Safari): the canvas is shown as its own layer and never read back, so it doesn't need to keep its
  // drawing buffer (keeping it costs Safari an extra copy every frame; Dec 9 2026).
  const renderer = new WebGLRenderer({ canvas, antialias: !opts.lite, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: !opts.lite, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0); renderer.toneMapping = NeutralToneMapping; renderer.outputColorSpace = SRGBColorSpace;
  const refl = cnv(2, 2), rg = refl.getContext('2d'); // the box mirrored in the glossy floor
  const scene = new Scene();
  const glow = addLights(scene, renderer, opts.light);
  const MAIN = { ...GLOW, ...opts.light }.main;
  const box = await buildBox({ lockupUrl: opts.lockupUrl, emblemUrl: opts.emblemUrl, frontUrl: opts.frontUrl, sideUrl: opts.sideUrl, light: opts.light, res: opts.lite ? 512 : 1024 });
  const root = new Group(); root.add(box.cube); scene.add(root);
  const cam = new PerspectiveCamera(26, 1, .05, 60);
  const packs = [];
  let w = 2, h = 2, ppu = 100; // pixels per world unit at the box
  const v = new Vector3();

  function setSize(Wd, Hh, d, place) {
    w = Wd; h = Hh; renderer.setPixelRatio(d); renderer.setSize(Wd, Hh, false); refl.width = Math.round(Wd * d); refl.height = Math.round(Hh * d);
    cam.aspect = Wd / Hh; cam.clearViewOffset();
    // distance that makes the cube place.size px tall, then shift the view so its bottom sits on place.x/y
    const fov = cam.fov * Math.PI / 180;
    const dist = (H * Hh) / (2 * Math.tan(fov / 2) * place.size) * 1.1;
    cam.position.copy(CAM_DIR).multiplyScalar(dist).add(new Vector3(0, .55, 0)); cam.lookAt(0, .55, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    // center the cube's whole on-screen outline (all 8 corners) on place.x, its lowest corner on place.y
    let x0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const cx of [-W / 2, W / 2]) for (const cy of [0, H]) for (const cz of [-W / 2, W / 2]) {
      v.set(cx, cy, cz).project(cam); const px = (v.x + 1) / 2 * Wd, py = (1 - v.y) / 2 * Hh;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    cam.setViewOffset(Wd, Hh, (x0 + x1) / 2 - place.x, y1 - place.y, Wd, Hh); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    ppu = Hh / (2 * Math.tan(fov / 2) * dist);
  }
  function project(x, y, z) { root.updateMatrixWorld(); v.set(x, y, z).applyMatrix4(root.matrixWorld).project(cam); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h }; }

  // packs: [{ img (image or canvas), color }]
  // Each pack glows its tier colour two ways (Trevor, Dec 9 2026: "the glow is very faint and it's not really clear
  // which tier they are"): a soft halo behind it and a bright aura that hugs the pack's own outline.
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
  function aura(im) {
    // Blur by shrinking and growing the silhouette (no canvas shadowBlur: Safari clipped it into hard rectangles,
    // Trevor's iPhone Dec 9 2026). Three blur sizes summed give a bright edge with a long soft falloff.
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = Math.min(1, 192 / Math.max(iw, ih));
    const sw = Math.max(2, Math.round(iw * k)), sh = Math.max(2, Math.round(ih * k)), pad = Math.round(Math.max(sw, sh) * .32);
    const CW = sw + pad * 2, CH = sh + pad * 2;
    const sil = cnv(CW, CH), sg = sil.getContext('2d'); sg.drawImage(im, pad, pad, sw, sh);
    sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#fff'; sg.fillRect(0, 0, CW, CH);
    const c = cnv(CW, CH), g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    for (const [div, a] of [[24, 1], [10, .9], [4, .8]]) {
      const tw = Math.max(2, Math.round(CW / div)), th = Math.max(2, Math.round(CH / div)), t = cnv(tw, th), tg = t.getContext('2d');
      tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high'; tg.drawImage(sil, 0, 0, tw, th);
      g.globalAlpha = a; g.globalCompositeOperation = 'lighter'; g.drawImage(t, 0, 0, CW, CH);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; g.drawImage(sil, 0, 0); // only the outside glows
    // fade to nothing at the canvas edge so the plane never shows a straight border
    g.globalCompositeOperation = 'destination-in';
    g.setTransform(CW / 2, 0, 0, CH / 2, CW / 2, CH / 2); // unit circle = the canvas's inscribed ellipse
    const eg = g.createRadialGradient(0, 0, .72, 0, 0, 1);
    eg.addColorStop(0, '#000'); eg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = eg; g.fillRect(-1, -1, 2, 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
    return { t, sx: CW / sw, sy: CH / sh };
  }
  function setPacks(list) {
    for (const p of packs) scene.remove(p.g);
    packs.length = 0;
    list.forEach(it => {
      const g = new Group(), tc = new Color(it.color || CY).lerp(new Color(0xffffff), .12).multiplyScalar(1.35); // a touch brighter so blue/purple tiers glow as strongly as the rest
      // (The big soft bloom behind each pack is drawn by the 2D stage under this canvas: as an additive WebGL plane it
      // sparkled with random coloured pixels in iPhone Safari, Dec 9 2026.)
      const auraM = new MeshBasicMaterial({ color: tc, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
      const au = new Mesh(new PlaneGeometry(PACK_W, PACK_H), auraM); au.position.z = -.01; au.visible = false; g.add(au);
      const faceM = new MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false, side: DoubleSide, alphaTest: .02 });
      const face = new Mesh(new PlaneGeometry(PACK_W, PACK_H), faceM); g.add(face);
      const p = { g, face, auraM, au, w: PACK_W, setImg: null, white: tc.r > .9 && tc.g > .9 && tc.b > .9 };
      p.setImg = im => {
        if (!im) { faceM.color = new Color(it.color || CY); return; }
        const t = new CanvasTexture(im); t.colorSpace = SRGBColorSpace; t.anisotropy = maxAniso; faceM.map = t; faceM.color = new Color(0xffffff); faceM.needsUpdate = true;
        const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
        p.w = placeW(iw, ih);
        const s = Math.min(p.w / iw, PACK_H / ih);
        face.scale.set(iw * s / PACK_W, ih * s / PACK_H, 1);
        try { const a = aura(im); auraM.map = a.t; auraM.needsUpdate = true; au.scale.set(face.scale.x * a.sx, face.scale.y * a.sy, 1); au.visible = true; } catch {}
      };
      p.setImg(it.img); g.visible = false; scene.add(g);
      packs.push(p);
    });
  }

  // s: { drop (px), squash, tilt, spin (rad), crack (0..1), burst (0..1), energy (0..1), color (hex), reveal (0..1) }
  const col = new Color(), right = new Vector3(), up = new Vector3(), center = new Vector3();
  let reflCleared = false;
  function reflect(py, sq) {
    // the cube mirrored under the glass floor (y = 0), faded with distance from the floor line
    const vis = packs.map(p => p.g.visible); for (const p of packs) p.g.visible = false;
    root.position.y = -py; root.scale.set(1 + sq, -(1 - sq), 1 + sq); root.updateMatrixWorld();
    renderer.render(scene, cam);
    rg.setTransform(1, 0, 0, 1, 0, 0); rg.globalCompositeOperation = 'copy'; rg.drawImage(renderer.domElement, 0, 0, refl.width, refl.height);
    v.set(0, 0, 0).project(cam); const fy = (1 - v.y) / 2 * refl.height, fade = ppu * .75 * (refl.height / h);
    rg.globalCompositeOperation = 'destination-in';
    const gr = rg.createLinearGradient(0, fy, 0, fy + fade); gr.addColorStop(0, 'rgba(0,0,0,.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    rg.fillStyle = gr; rg.fillRect(0, 0, refl.width, refl.height);
    rg.globalCompositeOperation = 'source-over'; rg.clearRect(0, 0, refl.width, Math.max(0, fy - 2));
    packs.forEach((p, i) => { p.g.visible = vis[i]; });
  }
  /* Lite reflection (Dec 9 2026, Trevor: "the new mystery box one" lags on the phone). The mirrored box used to be
     copied out of WebGL into a 2D canvas every frame, and Safari stalls the page on each of those copies (measured in
     the iOS Simulator: ~9 ms of every frame). In lite the mirror is drawn straight into this canvas instead: the
     mirrored box first, then a full-screen pass that fades it out below the floor line exactly like the 2D gradient
     did (it multiplies what is there by the fade), then the real box and packs on top. */
  const fadeCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fadeMat = new ShaderMaterial({
    uniforms: { uFy: { value: 0 }, uFade: { value: 1 }, uH: { value: 1 }, uCut: { value: 2 } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform float uFy, uFade, uH, uCut; void main(){ float y = uH - gl_FragCoord.y; float a = y < uFy - uCut ? 0. : .42 * clamp(1. - (y - uFy) / uFade, 0., 1.); gl_FragColor = vec4(0., 0., 0., a); }',
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: ZeroFactor, blendDst: SrcAlphaFactor,
    blendEquationAlpha: AddEquation, blendSrcAlpha: ZeroFactor, blendDstAlpha: SrcAlphaFactor,
  });
  const fadeQuad = new Mesh(new PlaneGeometry(2, 2), fadeMat); fadeQuad.frustumCulled = false;
  const fadeScene = new Scene(); fadeScene.add(fadeQuad);
  function reflectInto(py, sq) {
    const vis = packs.map(p => p.g.visible); for (const p of packs) p.g.visible = false;
    root.position.y = -py; root.scale.set(1 + sq, -(1 - sq), 1 + sq); root.updateMatrixWorld();
    renderer.render(scene, cam);
    const bh = renderer.domElement.height; v.set(0, 0, 0).project(cam);
    fadeMat.uniforms.uH.value = bh; fadeMat.uniforms.uFy.value = (1 - v.y) / 2 * bh; fadeMat.uniforms.uFade.value = Math.max(1, ppu * .75 * (bh / h)); fadeMat.uniforms.uCut.value = 2 * (bh / h);
    renderer.render(fadeScene, fadeCam);
    packs.forEach((p, i) => { p.g.visible = vis[i]; });
  }
  function render(s) {
    if (opts.lite) renderer.autoClear = false;
    if (opts.lite) renderer.clear();
    if (scene.environmentRotation) scene.environmentRotation.y = Math.sin((s.time || 0) * .45) * .6; // a slow moving shine
    root.rotation.set(0, s.spin || 0, s.tilt || 0);
    box.pose(s.crack || 0, s.burst || 0);
    // the mirrored box costs a second full render; once the box has dissolved there's nothing left to mirror
    // (packs never show in it), so skip it (Trevor, Dec 9 2026: the phone started to lag)
    if ((s.burst || 0) < 1) { if (opts.lite) { reflectInto(-(s.drop || 0) / ppu, s.squash || 0); renderer.clearDepth(); } else reflect(-(s.drop || 0) / ppu, s.squash || 0); }
    else if (!reflCleared) { rg.setTransform(1, 0, 0, 1, 0, 0); rg.clearRect(0, 0, refl.width, refl.height); reflCleared = true; }
    if ((s.burst || 0) < 1) reflCleared = false;
    root.position.y = -(s.drop || 0) / ppu;
    root.scale.set(1 + (s.squash || 0), 1 - (s.squash || 0), 1 + (s.squash || 0));
    root.rotation.set(0, s.spin || 0, s.tilt || 0);
    box.pose(s.crack || 0, s.burst || 0);
    col.set(s.color || MAIN);
    box.coreMat.color.set('#ffffff').lerp(col, .35 * (1 - (s.crack || 0)));
    box.coreMat.opacity = .9 * (1 - Math.min(1, (s.burst || 0) * 3.2)); // light, not a white block, once the tiles open
    box.haloMat.opacity = .16 + (s.energy || 0) * .3; box.halo2.opacity = .05 + (s.energy || 0) * .14;
    box.haloMat.color.set(MAIN).lerp(col, (s.crack || 0) * .6); box.halo2.color.copy(box.haloMat.color);
    glow.intensity = (s.burst || 0) * 4; glow.color.copy(col);
    const n = packs.length, rv = s.reveal || 0;
    // Squarely facing the camera, centered on the cube's screen position; they spin in together (the middle one first
    // by a hair). Wide screens: one even row. Tall phone screens: two rows (3 over 2) so every pack is about twice as
    // big (Trevor, Dec 9 2026: the five packs looked small and low quality on his phone). Room is left under each pack
    // for its tier name.
    const viewW = w / ppu, viewH = h / ppu;
    const rows = n >= 4 && w / h < .9 ? 2 : 1, perRow = Math.ceil(n / rows);
    const inRowOf = r => packs.slice(r ? perRow : 0, r ? n : perRow), wide = l => l.reduce((t, p) => t + p.w, 0);
    const fitW = viewW * .9 / (Math.max(perRow * PACK_W, wide(inRowOf(0)), wide(inRowOf(1))) * 1.14), fitH = viewH * (rows > 1 ? .66 : .5) / (rows * PACK_H * 1.32);
    const fit = Math.min(rows > 1 ? 1.9 : 1.6, fitW, fitH);
    const step = fit * 1.14, rowStep = PACK_H * fit * 1.32;
    right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
    center.set(0, root.position.y + H * .5, 0);
    packs.forEach((p, i) => {
      const r = rows > 1 ? (i < perRow ? 0 : 1) : 0, inRow = r ? n - perRow : Math.min(n, perRow), col = r ? i - perRow : i;
      const off = col - (inRow - 1) / 2, d = Math.max(0, Math.min(1, (rv - Math.abs(off) * .04 - r * .08) / .7));
      const k = 1 - Math.pow(1 - d, 3), row = inRowOf(r), x = wide(row.slice(0, col)) + p.w / 2 - wide(row) / 2;
      p.k = k; p.g.visible = d > 0; if (!p.g.visible) return;
      const rowOff = rows > 1 ? ((rows - 1) / 2 - r) * rowStep + rowStep * .06 : 0;
      p.g.position.copy(center).addScaledVector(right, x * step * k).addScaledVector(up, k * (.12 + rowOff));
      p.g.quaternion.copy(cam.quaternion);
      p.g.rotateY((1 - k) * Math.PI * 2);
      // once out, each pack hovers: a slow bob and a slight sway, out of step with its neighbours
      const tm = (s.time || 0) + i * 1.3;
      p.g.position.addScaledVector(up, Math.sin(tm * 1.5) * .02 * k);
      p.g.rotateY(Math.sin(tm * .9) * .1 * k); p.g.rotateZ(Math.sin(tm * 1.1 + 1) * .02 * k);
      p.g.scale.setScalar((.2 + k * .8) * fit);
      const pulse = .85 + .15 * Math.sin(tm * 2.4);
      p.pulse = pulse; p.auraM.opacity = k * pulse * (p.white ? .55 : 1); // white (Common) reads brighter, so a softer edge
    });
    renderer.render(scene, cam);
  }
  function dispose() { try { renderer.dispose(); renderer.forceContextLoss(); } catch {} }
  function setPackImg(i, im) { packs[i]?.setImg(im); }
  // where each pack sits on screen (after render): bottom-centre, width and how far it has come out (k 0..1)
  function packInfo() {
    return packs.map(p => {
      if (!p.g.visible) return null;
      p.g.updateMatrixWorld();
      const sx = p.face.scale.x * PACK_W / 2, sy = p.face.scale.y * PACK_H / 2;
      v.set(-sx, -sy, 0).applyMatrix4(p.g.matrixWorld).project(cam); const x0 = (v.x + 1) / 2 * w, yb = (1 - v.y) / 2 * h;
      v.set(sx, -sy, 0).applyMatrix4(p.g.matrixWorld).project(cam); const x1 = (v.x + 1) / 2 * w, yb2 = (1 - v.y) / 2 * h;
      v.set(0, sy, 0).applyMatrix4(p.g.matrixWorld).project(cam); const yt = (1 - v.y) / 2 * h;
      return { x: (x0 + x1) / 2, y: Math.max(yb, yb2), top: yt, w: Math.abs(x1 - x0), k: p.k || 0, pulse: p.pulse || 1 };
    });
  }
  return { canvas, reflection: opts.lite ? null : refl, setSize, render, project, setPacks, setPackImg, packInfo, dispose, get ppu() { return ppu; } };
}

// Still renders (product picture / fallback pieces) for the build scripts.
async function stills(opts) {
  const S = opts.size || 1600;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(S, S); renderer.setClearColor(0, 0); renderer.toneMapping = NeutralToneMapping; renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene(); addLights(scene, renderer, opts.light);
  const box = await buildBox(opts); scene.add(box.cube);
  const cam = new PerspectiveCamera(opts.fov || 26, 1, .1, 50);
  return (name, edgeOnly, o = {}) => {
    cam.position.set(o.camX ?? 1.25, o.camY ?? 2.1, o.camZ ?? 4.9); cam.lookAt(0, o.lookY ?? .5, 0);
    box.pose(o.crack || 0, o.burst || 0);
    const saved = [];
    scene.traverse(m => { if (m.isMesh && (edgeOnly ? m.userData.edge !== 1 : m.userData.edge === 2)) { saved.push([m, m.material, m.visible]); if (edgeOnly && !m.userData.edge && m !== box.core) m.material = new MeshBasicMaterial({ color: 0, side: DoubleSide }); else if (!edgeOnly) m.visible = false; } });
    renderer.render(scene, cam);
    const url = renderer.domElement.toDataURL('image/png');
    for (const [m, mm, vis] of saved) { m.material = mm; m.visible = vis; }
    return url;
  };
}

window.CardbitBox3D = { create, stills };
