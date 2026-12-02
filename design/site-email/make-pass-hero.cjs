// Builds public/site/assets/email/cb-hero-pass.jpg: Latch in the real Pack Pass Plus / Pro / Ultimate
// frames on the email's teal glow. Run from repo root: node design/site-email/make-pass-hero.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const root = path.resolve("public");
const uri = (p) => "data:" + (p.endsWith(".svg") ? "image/svg+xml" : "image/webp") + ";base64," + fs.readFileSync(path.join(root, p)).toString("base64");
const font = uri("site/assets/cardbit-outfit-800-latin.woff2").replace("image/webp", "font/woff2");
const tiers = [
  ["plus", "site/assets/cardbit-icon-latch.webp", "Plus", 330],
  ["ultimate", "site/assets/cardbit-icon-latch-gold.webp", "Ultimate", 450],
  ["pro", "site/assets/cardbit-icon-latch-holo.webp", "Pro", 330],
];
const html = `<!doctype html><html><head><style>
@font-face{font-family:O;src:url(${font}) format("woff2");font-weight:800}
*{margin:0;box-sizing:border-box}
body{width:596px;height:335px;overflow:hidden;background:radial-gradient(60% 75% at 50% 58%,rgba(0,120,125,.6),rgba(11,17,20,0) 70%),#0b1114;font-family:O,sans-serif}
.row{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:4px;padding-top:14px}
.t{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px}
.f{position:relative}
.f img.i{position:absolute;left:16.4%;top:13.3%;width:67.2%;height:67.2%;border-radius:50%;object-fit:cover}
.f img.r{position:absolute;inset:0;width:100%;height:100%}
.l{color:#d4e0df;font-weight:800;font-size:15px;letter-spacing:.4px}
.t.u .l{color:#FFB65C}
.k{position:absolute;top:18px;left:0;right:0;text-align:center}
.k span{display:inline-block;padding:5px 12px;border-radius:999px;background:#0f2a2b;color:#00e6e1;font-weight:800;font-size:12px;letter-spacing:.4px}
</style></head><body><div class="row">
${tiers.map(([id, icon, name, px]) => `<div class="t ${id === "ultimate" ? "u" : ""}"><div class="f" style="width:${px / 2}px;height:${px / 2}px"><img class="i" src="${uri(icon)}"><img class="r" src="${uri(`site/img/pass/frames/${id}.svg`)}"></div></div>`).join("")}
</div></body></html>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 596, height: 335 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await p.setContent(html);
  await p.waitForTimeout(400);
  await p.screenshot({ path: "public/site/assets/email/cb-hero-pass.jpg", type: "jpeg", quality: 86 });
  await b.close();
  console.log("ok");
})();
