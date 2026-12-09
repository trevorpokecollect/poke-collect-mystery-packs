/* Cardbit site: live 3D Booster Mystery Box (Trevor, Dec 8 2026). A sealed "digital" cube that drops onto the stage
   floor, lights up through its seams when tapped, bursts apart and reveals the five stored packs in an even row.
   Packaging: wraparound art (img/booster-box/face-front-v2 = ChatGPT front panel with the live lockup pasted in;
   face-plain-v2 = the same foil without text, which the sides, back and top are composed on here with the live
   emblem, lockup and Outfit 800), rounded chrome edges with a thin cyan inlay, studio lighting with a lit and a
   shadow side, and a slowly moving environment shine.

   Source of public/site/js/cardbit-site-box3d.js. Rebuild after editing (three pinned so the output is repeatable):
     npm i --no-save three@0.187.0 esbuild@0.25
     npx esbuild scripts/site/box3d/box3d.src.js --bundle --minify --format=iife --target=es2020 \
       --legal-comments=none --outfile=public/site/js/cardbit-site-box3d.js
   three.js is MIT licensed (c) 2010-2026 three.js authors. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, BoxGeometry, PlaneGeometry, MeshPhysicalMaterial,
  MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, NeutralToneMapping, AmbientLight,
  DirectionalLight, PointLight, Color, CylinderGeometry, SphereGeometry, Euler, AdditiveBlending, Vector3, DoubleSide, PMREMGenerator, BackSide,
} from 'three';

const CY = '#45e3ec';
const W = 1, H = 1;                       // the cube
const PACK_W = .4, PACK_H = .66;

const loadImg = src => new Promise(r => { if (!src) return r(null); const i = new Image(); i.decoding = 'async'; i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function tex(c) { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; }

function baseFace(c) { // fallback foil when the plain panel can't load: the panel's midnight navy-to-teal
  const w = c.width, h = c.height, g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0b3550'); gr.addColorStop(.5, '#06182c'); gr.addColorStop(1, '#0a3a48');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#45e3ec'; g.fillRect(0, h * .93, w, h * .006);
  return g;
}
function haloTex() {
  const c = cnv(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new CanvasTexture(c);
}

// Builds the sealed digital cube: each face is a grid of tiles (so light can break through the seams and the cube can
// burst apart), a bright core inside that only shows through the seams, and glowing edges.
const N = 6; // tiles per face edge
async function buildBox({ lockupUrl, emblemUrl, frontUrl, plainUrl, res = 1024 }) {
  try { await document.fonts?.load?.('800 100px Outfit'); } catch {}
  const [lockup, emblem, frontImg, plainImg] = await Promise.all([loadImg(lockupUrl), loadImg(emblemUrl), loadImg(frontUrl), loadImg(plainUrl)]);
  let emb = emblem;
  if (lockup && !emblem) { // the emblem is the left part of the lockup (up to the first fully clear column)
    const c = cnv(lockup.width, lockup.height), g = c.getContext('2d'); g.drawImage(lockup, 0, 0);
    try { const d = g.getImageData(0, 0, c.width, c.height).data; let cut = 0;
      for (let x = 20; x < c.width * .4 && !cut; x++) { let any = false; for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 20) { any = true; break; } if (!any) cut = x; }
      if (cut) { const e = cnv(cut, c.height); e.getContext('2d').drawImage(lockup, 0, 0); emb = e; } } catch {}
  }
  // Real packaging: a lit side and a shadow side (only a faint self-glow so it never goes black on the dark stage),
  // a calm dark foil with a clearcoat that catches the moving studio light.
  const mat = map => new MeshPhysicalMaterial({ map, emissiveMap: map, emissive: new Color(0xffffff), emissiveIntensity: .22, roughness: .5, metalness: .35, clearcoat: 1, clearcoatRoughness: .1, side: DoubleSide });
  const edgeMat = new MeshStandardMaterial({ color: new Color('#d8f3f6'), metalness: 1, roughness: .2, transparent: true }); // chrome trim
  const lineMat = new MeshBasicMaterial({ color: new Color('#7ff3fb'), toneMapped: false, transparent: true });          // thin cyan inlay in the trim
  const haloMat = new MeshBasicMaterial({ color: new Color(CY), transparent: true, opacity: .1, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo2 = haloMat.clone(); halo2.opacity = .04;
  const coreMat = new MeshBasicMaterial({ color: new Color('#bff9ff'), toneMapped: false, transparent: true, opacity: 1 });
  const cube = new Group(), tiles = [], edgeGroup = new Group();
  // Wraparound package art (img/booster-box/, made in ChatGPT; live lockup pasted in): the front panel, and a plain
  // panel of the same foil that the sides, top and back are composed on here with the live emblem, lockup and Outfit.
  const art = im => { const t = new CanvasTexture(im); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; };
  const FONT = '"Cardbit Outfit", Outfit, "Cardbit Outfit Fallback", Arial, sans-serif';
  try { await Promise.all([document.fonts?.load?.('800 100px "Cardbit Outfit"'), document.fonts?.load?.('800 100px Outfit')]); } catch {}
  const panel = (fn, flip) => { const R = 1024, c = cnv(R, R), g = c.getContext('2d');
    if (plainImg) { if (flip) { g.save(); g.translate(R, 0); g.scale(-1, 1); } g.drawImage(plainImg, 0, 0, R, R); if (flip) g.restore(); } else baseFace(c);
    fn(g, R); return c; };
  const glowDraw = (g, im, x, y, w, h, blur) => { g.save(); g.shadowColor = 'rgba(0,8,14,.85)'; g.shadowBlur = blur; g.shadowOffsetY = blur * .2; g.drawImage(im, x, y, w, h); g.restore(); g.drawImage(im, x, y, w, h); };
  const sideArt = flip => panel((g, R) => {
    if (emb) { const eh = R * .28, ew = eh * (emb.width / emb.height); glowDraw(g, emb, R / 2 - ew / 2, R * .13, ew, eh, R * .03); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#ffffff';
    g.save(); g.shadowColor = 'rgba(0,8,14,.8)'; g.shadowBlur = R * .02;
    g.font = `800 ${R * .2}px ${FONT}`; g.fillText('5', R / 2, R * .64);
    g.font = `800 ${R * .082}px ${FONT}`; g.fillText('SEALED', R / 2, R * .755, R * .84); g.fillText('BOOSTER PACKS', R / 2, R * .85, R * .84);
    g.restore();
    g.fillStyle = '#45e3ec'; g.fillRect(R * .42, R * .672, R * .16, R * .008);
  }, flip);
  const topArt = () => panel((g, R) => {
    if (lockup) { const lw = R * .82, lh = lw * lockup.height / lockup.width; glowDraw(g, lockup, R / 2 - lw / 2, R / 2 - lh / 2, lw, lh, R * .03); }
  });
  const backArt = (flip = true) => panel((g, R) => {
    if (lockup) { const lw = R * .7, lh = lw * lockup.height / lockup.width; glowDraw(g, lockup, R / 2 - lw / 2, R * .36 - lh / 2, lw, lh, R * .03); }
    g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.font = `800 ${R * .085}px ${FONT}`; g.fillText('BOOSTER MYSTERY BOX', R / 2, R * .6, R * .86);
    g.fillStyle = 'rgba(220,240,245,.8)'; g.font = `800 ${R * .045}px ${FONT}`; g.fillText('5 DIFFERENT SEALED BOOSTER PACKS', R / 2, R * .69, R * .86);
  }, flip);
  const faces = [
    { map: art(frontImg || backArt(false)), n: [0, 0, 1] },
    { map: art(sideArt(false)), n: [1, 0, 0] },
    { map: art(sideArt(true)), n: [-1, 0, 0] },
    { map: art(backArt()), n: [0, 0, -1] },
    { map: art(topArt()), n: [0, 1, 0] },
    { map: art(panel(() => {})), n: [0, -1, 0] },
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
  { // slightly rounded chrome edges (cylinders + corner balls) with a thin cyan inlay, and a faint halo for the energy
    const r = .016, w = W, h = H, d = W;
    const cyl = (len, rr, m, ud) => { const me = new Mesh(new CylinderGeometry(rr, rr, len, 20, 1, true), m); me.userData.edge = ud; return me; };
    const add = (len, axis, x, y, z) => {
      const parts = [cyl(len, r, edgeMat, 1), cyl(len, r * .3, lineMat, 1)];
      const hb = axis === 'x' ? new BoxGeometry(len + r * 5, r * 5, r * 5) : axis === 'y' ? new BoxGeometry(r * 5, len + r * 5, r * 5) : new BoxGeometry(r * 5, r * 5, len + r * 5);
      const hm = new Mesh(hb, haloMat); hm.userData.edge = 2;
      for (const m of parts) { if (axis === 'x') m.rotation.z = Math.PI / 2; else if (axis === 'z') m.rotation.x = Math.PI / 2; m.position.set(x, y, z); edgeGroup.add(m); }
      // the inlay peeks out along the outer ridge of the chrome as a thin cyan line
      const o = new Vector3(axis === 'x' ? 0 : Math.sign(x), axis === 'y' ? 0 : Math.sign(y - h / 2), axis === 'z' ? 0 : Math.sign(z)).normalize().multiplyScalar(r * .8);
      parts[1].position.add(o);
      hm.position.set(x, y, z); edgeGroup.add(hm);
    };
    for (const sy of [0, h]) { add(w, 'x', 0, sy, d / 2); add(w, 'x', 0, sy, -d / 2); add(d, 'z', w / 2, sy, 0); add(d, 'z', -w / 2, sy, 0); }
    for (const sx of [-w / 2, w / 2]) for (const sz of [-d / 2, d / 2]) add(h, 'y', sx, h / 2, sz);
    const ball = new SphereGeometry(r, 20, 14);
    for (const sx of [-w / 2, w / 2]) for (const sy of [0, h]) for (const sz of [-d / 2, d / 2]) { const m = new Mesh(ball, edgeMat); m.position.set(sx, sy, sz); m.userData.edge = 1; edgeGroup.add(m); }
  }
  cube.add(edgeGroup);
  // crack: 0 = solid, 1 = seams wide open; burst: 0..1 tiles fly out, spin and shrink away
  function pose(crack = 0, burst = 0) {
    const gap = 1 - crack * .12;
    for (const t of tiles) {
      const b = Math.max(0, Math.min(1, (burst - t.seed * .18) / .82));
      const out = b * b * (2.2 + t.seed * 1.6);
      t.m.position.set(t.home.x * (1 + b * .9), t.home.y * (1 + b * .9), crack * .006 * Math.sin(t.seed * 40) + out);
      t.m.rotation.set(b * (t.seed - .5) * 7, b * (t.seed * 1.3 - .4) * 7, b * (t.seed - .3) * 4);
      t.m.scale.setScalar(Math.max(.001, gap * (1 - b * b)));
    }
    edgeMat.opacity = lineMat.opacity = 1 - Math.min(1, burst * 3);
    edgeGroup.visible = burst < .34;
    core.visible = burst < .2; core.scale.setScalar(1 + burst * 2);
  }
  pose(0, 0);
  return { cube, tiles, core, coreMat, edgeMat, lineMat, haloMat, halo2, pose };
}

function addLights(scene, renderer, envIntensity = .9) {
  // a studio environment (one big soft key panel up front-left, a cyan strip at the back right) for the chrome and
  // the clearcoat; rotating it slowly sweeps a live shine across the box (scene.environmentRotation)
  try {
    const env = new Scene(); env.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial({ color: 0x05141c, side: BackSide })));
    const panel = (c, x, y, z, sw, sh) => { const m = new Mesh(new PlaneGeometry(sw, sh), new MeshBasicMaterial({ color: c, side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
    panel(0xffffff, -3.2, 3, 3.4, 2.6, 4.5); panel(0x7ff6ff, 4, 1.2, -2.5, .8, 4); panel(0xbfefff, 0, 4.8, 1, 4, 1.2);
    const pm = new PMREMGenerator(renderer); scene.environment = pm.fromScene(env, .03).texture; scene.environmentIntensity = envIntensity; pm.dispose();
  } catch {}
  scene.add(new AmbientLight(0x8fb8c4, .55));
  const key = new DirectionalLight(0xffffff, 3.4); key.position.set(-2.4, 3.2, 3.2); scene.add(key);   // lit front/left/top
  const fill = new DirectionalLight(0x9fdfff, .45); fill.position.set(3, .6, 1.2); scene.add(fill);      // the right side stays in shade
  const rim = new DirectionalLight(0x45e3ec, 1.6); rim.position.set(2.5, 2, -3); scene.add(rim);
  const glow = new PointLight(0x7ff8ff, 0, 3, 1.2); glow.position.set(0, .75, 0); scene.add(glow);
  return glow;
}

// Live stage renderer used by the box cinematic.
async function create(opts = {}) {
  const canvas = cnv(2, 2);
  const renderer = new WebGLRenderer({ canvas, antialias: !opts.lite, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  const refl = cnv(2, 2), rg = refl.getContext('2d'); // the cube mirrored in the glass floor
  renderer.setClearColor(0x000000, 0); renderer.toneMapping = NeutralToneMapping; renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene();
  const glow = addLights(scene, renderer);
  const box = await buildBox({ lockupUrl: opts.lockupUrl, emblemUrl: opts.emblemUrl, frontUrl: opts.frontUrl, plainUrl: opts.plainUrl, res: opts.lite ? 512 : 1024 });
  const root = new Group(); root.add(box.cube); scene.add(root);
  const cam = new PerspectiveCamera(26, 1, .05, 60);
  const halo = haloTex();
  const packs = [];
  let w = 2, h = 2, ppu = 100; // pixels per world unit at the box
  const v = new Vector3();

  // Camera = the stage's floor camera (cardbit-site-stage.js): a level pinhole camera with focal length = canvas
  // height, eye .32 floor units above the glass, horizon at place.ratio of the height above the platform. So the cube
  // stands ON that floor in true perspective (its edges run to the same vanishing point as the grid).
  function setSize(Wd, Hh, d, place) {
    w = Wd; h = Hh; renderer.setPixelRatio(d); renderer.setSize(Wd, Hh, false); refl.width = Math.round(Wd * d); refl.height = Math.round(Hh * d);
    const ratio = place.ratio || .2, hzY = Math.max(Hh * .12, place.y - Hh * ratio), dep = (place.y - hzY) / Hh;
    const zF = .32 / dep;                         // floor depth of the platform point
    const sc = zF * place.size / Hh;              // floor units per cube unit (cube place.size px tall)
    cam.fov = 2 * Math.atan(.5) * 180 / Math.PI; cam.aspect = Wd / Hh;
    cam.position.set(0, .32 / sc, zF / sc); cam.lookAt(0, .32 / sc, 0);
    cam.setViewOffset(Wd, Hh, Wd / 2 - place.x, Hh / 2 - hzY, Wd, Hh); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    ppu = place.size;
  }
  function project(x, y, z) { root.updateMatrixWorld(); v.set(x, y, z).applyMatrix4(root.matrixWorld).project(cam); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h }; }

  // packs: [{ img (image or canvas), color }]
  function setPacks(list) {
    for (const p of packs) scene.remove(p.g);
    packs.length = 0;
    list.forEach(it => {
      const g = new Group();
      const glowM = new MeshBasicMaterial({ map: halo, color: new Color(it.color || CY), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
      const gl = new Mesh(new PlaneGeometry(PACK_W * 2.4, PACK_H * 1.8), glowM); gl.position.z = -.02; g.add(gl);
      const faceM = new MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false, side: DoubleSide, alphaTest: .02 });
      const face = new Mesh(new PlaneGeometry(PACK_W, PACK_H), faceM); g.add(face);
      const setImg = im => {
        if (!im) { faceM.color = new Color(it.color || CY); return; }
        const t = new CanvasTexture(im); t.colorSpace = SRGBColorSpace; faceM.map = t; faceM.color = new Color(0xffffff); faceM.needsUpdate = true;
        const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, s = Math.min(PACK_W / iw, PACK_H / ih);
        face.scale.set(iw * s / PACK_W, ih * s / PACK_H, 1);
      };
      setImg(it.img); g.visible = false; scene.add(g);
      packs.push({ g, face, glowM, setImg });
    });
  }

  // s: { drop (px), squash, tilt, spin (rad), crack (0..1), burst (0..1), energy (0..1), color (hex), reveal (0..1) }
  const col = new Color(), right = new Vector3(), up = new Vector3(), center = new Vector3();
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
  function render(s) {
    if (scene.environmentRotation) scene.environmentRotation.y = Math.sin((s.time || performance.now() / 1000) * .45) * .55;
    root.rotation.set(0, s.spin || 0, s.tilt || 0);
    box.pose(s.crack || 0, s.burst || 0);
    reflect(-(s.drop || 0) / ppu, s.squash || 0);
    root.position.y = -(s.drop || 0) / ppu;
    root.scale.set(1 + (s.squash || 0), 1 - (s.squash || 0), 1 + (s.squash || 0));
    box.pose(s.crack || 0, s.burst || 0);
    col.set(s.color || CY);
    box.coreMat.color.set('#ffffff').lerp(col, .35 * (1 - (s.crack || 0)));
    box.coreMat.opacity = 1;
    box.haloMat.opacity = .04 + (s.energy || 0) * .3; box.halo2.opacity = .015 + (s.energy || 0) * .14;
    box.haloMat.color.set(CY).lerp(col, (s.crack || 0) * .6); box.halo2.color.copy(box.haloMat.color);
    glow.intensity = (s.burst || 0) * 4; glow.color.copy(col);
    const n = packs.length, rv = s.reveal || 0;
    // an even row: every pack the same size and height, evenly spaced, squarely facing the camera, centered on the
    // cube's screen position; they spin in together (the middle one first by a hair)
    const viewW = w / ppu, fit = Math.min(1.45, viewW * .88 / (n * PACK_W * 1.12));
    const step = Math.min(PACK_W * fit * 1.18, viewW * .88 / Math.max(1, n));
    right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
    center.set(0, root.position.y + H * .5, 0);
    packs.forEach((p, i) => {
      const off = i - (n - 1) / 2, d = Math.max(0, Math.min(1, (rv - Math.abs(off) * .04) / .7));
      const k = 1 - Math.pow(1 - d, 3);
      p.g.visible = d > 0; if (!p.g.visible) return;
      p.g.position.copy(center).addScaledVector(right, off * step * k).addScaledVector(up, k * .12);
      p.g.quaternion.copy(cam.quaternion);
      p.g.rotateY((1 - k) * Math.PI * 2);
      p.g.scale.setScalar((.2 + k * .8) * fit);
      p.glowM.opacity = k * .9;
    });
    renderer.render(scene, cam);
  }
  function dispose() { try { renderer.dispose(); renderer.forceContextLoss(); } catch {} }
  function setPackImg(i, im) { packs[i]?.setImg(im); }
  return { canvas, reflection: refl, setSize, render, project, setPacks, setPackImg, dispose, get ppu() { return ppu; } };
}

// Still renders (product picture / fallback pieces) for the build scripts.
async function stills(opts) {
  const S = opts.size || 1600;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(S, S); renderer.setClearColor(0, 0); renderer.toneMapping = NeutralToneMapping; renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene(); addLights(scene, renderer);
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
