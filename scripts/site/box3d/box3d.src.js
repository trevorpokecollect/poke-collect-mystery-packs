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
  BufferGeometry, Float32BufferAttribute, IcosahedronGeometry, Sprite, SpriteMaterial, Quaternion,
} from 'three';

const CY = '#45e3ec';
const W = 1, H = 1;                       // the cube
const PACK_W = .4, PACK_H = .66;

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
// Voronoi shards of the unit square (jittered grid of sites, each cell clipped by the bisectors of all the others).
function shardCells(seed, n = 4) {
  let s = seed * 7919 + 13; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const sites = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) sites.push([(x + .15 + rnd() * .7) / n, (y + .15 + rnd() * .7) / n]);
  return sites.map((si, i) => {
    let poly = [[0, 0], [1, 0], [1, 1], [0, 1]];
    sites.forEach((sj, j) => {
      if (i === j || !poly.length) return;
      const nx = sj[0] - si[0], ny = sj[1] - si[1], mx = (si[0] + sj[0]) / 2, my = (si[1] + sj[1]) / 2;
      const side = p => (p[0] - mx) * nx + (p[1] - my) * ny;
      const out = [];
      for (let k = 0; k < poly.length; k++) {
        const A = poly[k], B = poly[(k + 1) % poly.length], da = side(A), db = side(B);
        if (da <= 0) out.push(A);
        if ((da <= 0) !== (db <= 0)) { const t = da / (da - db); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
      }
      poly = out;
    });
    return poly;
  }).filter(p => p.length >= 3);
}

// Builds the digital glass cube (Trevor, Dec 8 2026): dark glossy glass panels with the artwork glowing on them like a
// hologram, an energy core floating inside, glowing edges. Each face is cut into glass shards; the cracks between them
// light up as the box charges, then the shards blow outward and dissolve.
async function buildBox({ lockupUrl, emblemUrl, frontUrl, sideUrl, res = 1024 }) {
  try { await document.fonts?.load?.('800 100px Outfit'); } catch {}
  const [lockup, emblem, frontImg, sideImg] = await Promise.all([loadImg(lockupUrl), loadImg(emblemUrl), loadImg(frontUrl), loadImg(sideUrl)]);
  let emb = emblem;
  if (lockup && !emblem) { // the emblem is the left part of the lockup (up to the first fully clear column)
    const c = cnv(lockup.width, lockup.height), g = c.getContext('2d'); g.drawImage(lockup, 0, 0);
    try { const d = g.getImageData(0, 0, c.width, c.height).data; let cut = 0;
      for (let x = 20; x < c.width * .4 && !cut; x++) { let any = false; for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 20) { any = true; break; } if (!any) cut = x; }
      if (cut) { const e = cnv(cut, c.height); e.getContext('2d').drawImage(lockup, 0, 0); emb = e; } } catch {}
  }
  // glass: near-black tinted glass with mirror-like clearcoat; the art glows from within (emissive) like a hologram
  const glassMats = [];
  const mat = map => { const m = new MeshPhysicalMaterial({ color: new Color('#071824'), map, emissiveMap: map, emissive: new Color('#d8ffff'), emissiveIntensity: .8, roughness: .06, metalness: .15, clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .93, depthWrite: false, side: DoubleSide }); glassMats.push(m); return m; };
  const edgeMat = new MeshBasicMaterial({ color: new Color('#a6f9ff'), toneMapped: false, transparent: true, side: DoubleSide });
  const haloMat = new MeshBasicMaterial({ color: new Color(CY), transparent: true, opacity: .22, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide });
  const halo2 = haloMat.clone(); halo2.opacity = .08;
  const cube = new Group(), tiles = [], edgeGroup = new Group();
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
  // crack lines: three sets that light up on taps 1, 2 and 3
  const crackSets = [[], [], []];
  const crackMats = [0, 1, 2].map(() => new MeshBasicMaterial({ color: new Color('#e9feff'), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide }));
  let fi = 0;
  for (const f of faces) {
    const m = mat(f.map), nrm = new Vector3(...f.n);
    const holder = new Group(); holder.lookAt(nrm); holder.position.copy(nrm).multiplyScalar(W / 2); holder.position.y += H / 2; holder.updateMatrix();
    const cells = shardCells(fi * 31 + 7, 4);
    const seen = new Set();
    for (const poly of cells) {
      const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
      const pos = [], uv = [];
      for (let k = 1; k < poly.length - 1; k++) for (const P of [poly[0], poly[k], poly[k + 1]]) { pos.push((P[0] - cx) * W, (P[1] - cy) * H, 0); uv.push(P[0], P[1]); }
      const geo = new BufferGeometry(); geo.setAttribute('position', new Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
      const t = new Mesh(geo, m); t.position.set((cx - .5) * W, (cy - .5) * H, 0); holder.add(t);
      tiles.push({ m: t, home: t.position.clone(), seed: Math.random(), r: Math.hypot(cx - .5, cy - .5) });
      // inner crack edges (not the cube's outer edges), deduped
      for (let k = 0; k < poly.length; k++) {
        const A = poly[k], B = poly[(k + 1) % poly.length];
        const onBorder = (A[0] < 1e-4 && B[0] < 1e-4) || (A[0] > 1 - 1e-4 && B[0] > 1 - 1e-4) || (A[1] < 1e-4 && B[1] < 1e-4) || (A[1] > 1 - 1e-4 && B[1] > 1 - 1e-4);
        const key = [A, B].map(p => p.map(v => v.toFixed(3)).join(',')).sort().join('|');
        if (onBorder || seen.has(key)) continue; seen.add(key);
        const a3 = new Vector3((A[0] - .5) * W, (A[1] - .5) * H, .003).applyMatrix4(holder.matrix), b3 = new Vector3((B[0] - .5) * W, (B[1] - .5) * H, .003).applyMatrix4(holder.matrix);
        crackSets[Math.floor(Math.random() * 3)].push([a3, b3, nrm]);
      }
    }
    cube.add(holder); fi++;
  }
  const crackGroup = new Group();
  crackSets.forEach((set, i) => {
    const pos = [], wd = .007;
    for (const [A, B, n] of set) {
      const d = B.clone().sub(A).normalize(), o = new Vector3().crossVectors(n, d).multiplyScalar(wd / 2);
      const p1 = A.clone().add(o), p2 = A.clone().sub(o), p3 = B.clone().add(o), p4 = B.clone().sub(o);
      for (const P of [p1, p2, p3, p3, p2, p4]) pos.push(P.x, P.y, P.z);
    }
    const geo = new BufferGeometry(); geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    const mesh = new Mesh(geo, crackMats[i]); mesh.renderOrder = 3; crackGroup.add(mesh);
  });
  cube.add(crackGroup);
  // energy core floating inside the glass
  const coreMat = new MeshBasicMaterial({ color: new Color('#bff9ff'), toneMapped: false, transparent: true, opacity: .9, blending: AdditiveBlending, depthWrite: false });
  const core = new Group(); core.position.y = H / 2;
  const coreBall = new Mesh(new IcosahedronGeometry(.07, 1), coreMat); core.add(coreBall);
  const haloT = haloTex();
  const coreHalo = new Sprite(new SpriteMaterial({ map: haloT, color: new Color(CY), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
  coreHalo.scale.setScalar(.9); core.add(coreHalo);
  const coreHalo2 = new Sprite(new SpriteMaterial({ map: haloT, color: new Color('#ffffff'), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
  coreHalo2.scale.setScalar(.35); core.add(coreHalo2);
  core.renderOrder = 1; cube.add(core);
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
  // crack 0..1 (cracks light up in three steps), burst 0..1 (shards blow outward, spin and dissolve), energy 0..1
  function pose(crack = 0, burst = 0, energy = .2, time = 0, color = CY) {
    for (const t of tiles) {
      const b = Math.max(0, Math.min(1, (burst - t.r * .25 - t.seed * .08) / .8));
      const out = b * (1.6 + t.seed * 1.4) + b * b * 1.2;
      const shiver = crack > .05 && burst === 0 ? Math.sin(time * 60 + t.seed * 50) * .0025 * crack : 0;
      t.m.position.set(t.home.x * (1 + b * 1.2), t.home.y * (1 + b * 1.2), out + shiver);
      t.m.rotation.set(b * (t.seed - .5) * 6, b * (t.seed * 1.3 - .4) * 6, b * (t.seed - .3) * 3);
      t.m.scale.setScalar(Math.max(.001, 1 - b * b));
    }
    for (const m of glassMats) { m.opacity = (.93 - Math.min(1, energy) * .28) * (1 - Math.min(1, burst * 1.5) * .6); m.emissiveIntensity = .75 + crack * .35; }
    crackMats.forEach((m, i) => { m.opacity = Math.max(0, Math.min(1, (crack - [.18, .45, .8][i]) / .12)) * (1 - Math.min(1, burst * 6)); m.color.set('#ffffff').lerp(new Color(color), .3); });
    edgeMat.opacity = 1 - Math.min(1, burst * 3);
    edgeGroup.visible = burst < .34;
    const pulse = 1 + Math.sin(time * (4 + energy * 10)) * .06 * (.3 + energy);
    const e = Math.min(1.4, energy + crack * .6);
    core.visible = burst < .35;
    const bf = Math.max(0, 1 - burst * 2.8);
    core.scale.setScalar((.55 + e * .5) * pulse * (1 + burst * 1.6));
    coreMat.opacity = (.35 + Math.min(1, e) * .55) * bf;
    coreBall.rotation.set(time * .9, time * 1.3, 0);
    coreMat.color.set('#ffffff').lerp(new Color(color), .45);
    coreHalo.material.color.set(color); coreHalo.material.opacity = Math.min(1, .18 + e * .6) * bf;
    coreHalo2.material.opacity = Math.min(1, .15 + e * .65) * bf;
  }
  pose(0, 0);
  return { cube, tiles, core, coreMat, edgeMat, haloMat, halo2, pose };
}

function addLights(scene, renderer, envIntensity = .3) {
  // a soft studio environment for the clearcoat reflections (no extra files to load)
  try {
    const env = new Scene(); env.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial({ color: 0x0d2a30, side: BackSide })));
    const panel = (c, x, y, z, s) => { const m = new Mesh(new PlaneGeometry(s, s), new MeshBasicMaterial({ color: c, side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
    panel(0xffffff, -3, 4, 3, 3); panel(0x9ff8ff, 4, 1, -2, 2.5); panel(0x6fdce6, 0, 4.8, 0, 3);
    const pm = new PMREMGenerator(renderer); scene.environment = pm.fromScene(env, .04).texture; scene.environmentIntensity = envIntensity; pm.dispose();
  } catch {}
  scene.add(new AmbientLight(0x6aa9b0, .9));
  const key = new DirectionalLight(0xffffff, 2.8); key.position.set(-2, 3, 3); scene.add(key);
  const rim = new DirectionalLight(0x45e3ec, 2.5); rim.position.set(3, 1.5, -2); scene.add(rim);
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
  const box = await buildBox({ lockupUrl: opts.lockupUrl, emblemUrl: opts.emblemUrl, frontUrl: opts.frontUrl, sideUrl: opts.sideUrl, res: opts.lite ? 512 : 1024 });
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

  // packs: [{ img (image or canvas), color }] as thin 3D foil packs (front picture, darker back, foil edges)
  function setPacks(list) {
    for (const p of packs) scene.remove(p.g);
    packs.length = 0;
    list.forEach((it, i) => {
      const g = new Group();
      const glowM = new MeshBasicMaterial({ map: halo, color: new Color(it.color || CY), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
      const gl = new Mesh(new PlaneGeometry(PACK_W * 2.4, PACK_H * 1.8), glowM); gl.position.z = -.03; g.add(gl);
      const front = new MeshBasicMaterial({ color: new Color(it.color || CY), toneMapped: false, transparent: true, alphaTest: .02 });
      const back = new MeshBasicMaterial({ color: new Color(it.color || CY).multiplyScalar(.35), toneMapped: false, transparent: true, alphaTest: .02 });
      const edge = new MeshPhysicalMaterial({ color: new Color('#cfefff'), metalness: .9, roughness: .25 });
      const face = new Mesh(new BoxGeometry(PACK_W, PACK_H, .02), [edge, edge, edge, edge, front, back]); g.add(face);
      const setImg = im => {
        if (!im) return;
        const t = new CanvasTexture(im); t.colorSpace = SRGBColorSpace;
        front.map = t; front.color = new Color(0xffffff); front.needsUpdate = true;
        const tb = t.clone(); tb.repeat.x = -1; tb.offset.x = 1; tb.needsUpdate = true; back.map = tb; back.color = new Color(.32, .36, .42); back.needsUpdate = true;
        const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, sc = Math.min(PACK_W / iw, PACK_H / ih);
        face.scale.set(iw * sc / PACK_W, ih * sc / PACK_H, 1);
      };
      setImg(it.img); g.visible = false; scene.add(g);
      // each pack bursts out of the core in its own direction, tumbling, before it settles into the row
      const a = (i + .5) / list.length * Math.PI * 2 + Math.random() * .6;
      packs.push({ g, face, glowM, setImg, dir: new Vector3(Math.cos(a) * .9, .5 + Math.random() * .6, .5 + Math.random() * .5), axis: new Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize(), spin: 4 + Math.random() * 4 });
    });
  }
  function setPackImg(i, im) { packs[i]?.setImg(im); }

  // s: { drop (px), squash, tilt, spin (rad), crack (0..1), burst (0..1), energy (0..1), color (hex), reveal (0..1) }
  const col = new Color(), right = new Vector3(), up = new Vector3(), center = new Vector3();
  const qT = new Quaternion(), start = new Vector3(), scatter = new Vector3(), target = new Vector3();
  const easeO = k => 1 - Math.pow(1 - k, 3), backO = k => { const c = 1.4; k -= 1; return k * k * ((c + 1) * k + c) + 1; };
  function render(s) {
    const t = performance.now() / 1000;
    const py = -(s.drop || 0) / ppu;
    col.set(s.color || CY);
    box.pose(s.crack || 0, s.burst || 0, s.energy || 0, t, s.color || CY);
    box.haloMat.opacity = .16 + (s.energy || 0) * .3; box.halo2.opacity = .05 + (s.energy || 0) * .14;
    box.haloMat.color.set(CY).lerp(col, (s.crack || 0) * .6); box.halo2.color.copy(box.haloMat.color);
    glow.intensity = (s.energy || 0) * 1.2 + (s.burst || 0) * 4; glow.color.copy(col); glow.position.set(0, py + .5, 0);
    root.rotation.set(0, s.spin || 0, s.tilt || 0);
    // 1) reflection: the cube mirrored under the glass floor (y = 0), faded with distance from the floor line
    const sy = 1 - (s.squash || 0);
    for (const p of packs) p.g.visible = false;
    root.position.y = -py; root.scale.set(1 + (s.squash || 0), -sy, 1 + (s.squash || 0));
    renderer.render(scene, cam);
    rg.setTransform(1, 0, 0, 1, 0, 0); rg.globalCompositeOperation = 'copy'; rg.drawImage(renderer.domElement, 0, 0, refl.width, refl.height);
    v.set(0, 0, 0).project(cam); const fy = (1 - v.y) / 2 * refl.height, fade = ppu * .75 * (refl.height / h);
    rg.globalCompositeOperation = 'destination-in';
    const gr = rg.createLinearGradient(0, fy, 0, fy + fade); gr.addColorStop(0, 'rgba(0,0,0,.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    rg.fillStyle = gr; rg.fillRect(0, 0, refl.width, refl.height);
    rg.globalCompositeOperation = 'source-over'; rg.clearRect(0, 0, refl.width, Math.max(0, fy - 2));
    // 2) the cube itself
    root.position.y = py; root.scale.set(1 + (s.squash || 0), sy, 1 + (s.squash || 0));
    // 3) packs: burst out of the core, tumble, then settle into an even row facing the camera
    const n = packs.length, rv = s.reveal || 0;
    const viewW = w / ppu, fit = Math.min(1.45, viewW * .88 / (n * PACK_W * 1.12));
    const step = Math.min(PACK_W * fit * 1.18, viewW * .88 / Math.max(1, n));
    right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
    center.set(0, py + H * .5, 0);
    packs.forEach((p, i) => {
      const off = i - (n - 1) / 2, d = Math.max(0, Math.min(1, rv / .85));
      p.g.visible = d > 0; if (!p.g.visible) return;
      const a = Math.min(1, d / .3), b = Math.max(0, Math.min(1, (d - .18) / .82));
      start.copy(center);
      scatter.copy(center).addScaledVector(right, p.dir.x * .9).addScaledVector(up, p.dir.y * .7).add(new Vector3(0, 0, p.dir.z * .8));
      target.copy(center).addScaledVector(right, off * step).addScaledVector(up, .12);
      p.g.position.copy(start).lerp(scatter, easeO(a)).lerp(target, backO(b));
      qT.setFromAxisAngle(p.axis, p.spin * (1 - easeO(b)));
      p.g.quaternion.copy(cam.quaternion).multiply(qT);
      p.g.scale.setScalar((.25 + .75 * easeO(a)) * fit * (1 + Math.sin(t * 2 + i) * .012 * b));
      p.glowM.opacity = easeO(b) * .9;
    });
    renderer.render(scene, cam);
  }
  function dispose() { try { renderer.dispose(); renderer.forceContextLoss(); } catch {} }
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
    box.pose(o.crack || 0, o.burst || 0, o.energy ?? .12, 1.2);
    const saved = [];
    scene.traverse(m => { if (m.isMesh && (edgeOnly ? m.userData.edge !== 1 : m.userData.edge === 2)) { saved.push([m, m.material, m.visible]); if (edgeOnly && !m.userData.edge && m !== box.core) m.material = new MeshBasicMaterial({ color: 0, side: DoubleSide }); else if (!edgeOnly) m.visible = false; } });
    renderer.render(scene, cam);
    const url = renderer.domElement.toDataURL('image/png');
    for (const [m, mm, vis] of saved) { m.material = mm; m.visible = vis; }
    return url;
  };
}

window.CardbitBox3D = { create, stills };
