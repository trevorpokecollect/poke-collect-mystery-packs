// Builds the Cardbits Gift Card designs: public/site/assets/gift/<design>.jpg (1200x750, shown on /gift-cards and in
// the gift email). Original art only: the site's own Latch and BitBots pictures on Cardbit colors.
// Run from repo root: node design/site-email/make-gift-cards.cjs  (needs playwright + Chrome)
const { chromium } = require(process.env.PW_MODULE || "playwright");
const fs = require("fs");
const path = require("path");
const root = path.resolve("public");
const mime = (p) => (p.endsWith(".svg") ? "image/svg+xml" : p.endsWith(".png") ? "image/png" : p.endsWith(".woff2") ? "font/woff2" : "image/webp");
const uri = (p) => `data:${mime(p)};base64,${fs.readFileSync(path.join(root, p)).toString("base64")}`;
const font = uri("site/assets/cardbit-outfit-800-latin.woff2");
const logo = uri("site/assets/email/cardbit-email-logo-dark.png");

// Seeded scatter so the art is the same on every build.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const flakes = (n, color) => Array.from({ length: n }, () => {
  const s = 6 + rnd() * 22, x = rnd() * 1200, y = rnd() * 750, o = 0.25 + rnd() * 0.6;
  return `<svg class="fx" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;opacity:${o}" viewBox="0 0 24 24"><g stroke="${color}" stroke-width="2" stroke-linecap="round"><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/></g></svg>`;
}).join("");
const confetti = (n) => Array.from({ length: n }, () => {
  const c = ["#00e6e1", "#FFB65C", "#6f86ff", "#c77dff", "#f6faf9"][Math.floor(rnd() * 5)];
  const w = 8 + rnd() * 14, h = 4 + rnd() * 8, x = rnd() * 1200, y = rnd() * 750, r = rnd() * 180;
  return `<i class="fx" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${c};transform:rotate(${r}deg);border-radius:2px;opacity:.85"></i>`;
}).join("");
const sparkles = (n, color) => Array.from({ length: n }, () => {
  const s = 10 + rnd() * 26, x = rnd() * 1200, y = rnd() * 750, o = 0.35 + rnd() * 0.6;
  return `<svg class="fx" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;opacity:${o}" viewBox="0 0 24 24"><path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z" fill="${color}"/></svg>`;
}).join("");

const DESIGNS = {
  winter: {
    name: "Winter Wonder",
    bg: "radial-gradient(70% 90% at 70% 40%,#1d4f8a 0%,#14305a 40%,#0b1424 100%)",
    fx: () => flakes(70, "#dff6ff"),
    art: `<img style="right:70px;bottom:40px;width:330px" src="${uri("site/img/idles/cryobyte-aura.svg")}"><img style="right:360px;bottom:30px;width:300px" src="${uri("site/assets/cardbit-latch-cheer.webp")}">`,
    accent: "#9fe8ff",
    kicker: "Season's Greetings",
  },
  gift: {
    name: "Gift Box",
    bg: "linear-gradient(135deg,#2a3fd6 0%,#4057F5 45%,#2533a3 100%)",
    fx: () => `<div class="rib v"></div><div class="rib h"></div>` + sparkles(26, "#ffe0b0"),
    art: `<img style="right:120px;bottom:70px;width:400px;border-radius:50%;box-shadow:0 30px 80px #0008" src="${uri("site/assets/cardbit-icon-latch.webp")}">`,
    accent: "#FFB65C",
    kicker: "A Gift For You",
  },
  celebrate: {
    name: "Celebrate",
    bg: "radial-gradient(70% 90% at 65% 45%,#0f5a5c 0%,#0b2a2c 55%,#0b1114 100%)",
    fx: () => confetti(130),
    art: `<img style="right:90px;bottom:30px;width:430px" src="${uri("site/assets/cardbit-latch-cheer.webp")}">`,
    accent: "#00e6e1",
    kicker: "Let's Celebrate",
  },
  gold: {
    name: "Gold Foil",
    bg: "linear-gradient(125deg,#3a2608 0%,#8a5a12 30%,#f3c46b 52%,#9a6716 72%,#3a2608 100%)",
    fx: () => sparkles(40, "#fff3d1"),
    art: `<img style="right:110px;bottom:70px;width:400px;border-radius:50%;box-shadow:0 30px 80px #0009" src="${uri("site/assets/cardbit-icon-latch-gold.webp")}">`,
    accent: "#fff3d1",
    kicker: "Something Golden",
  },
};

const page = (d) => `<!doctype html><html><head><style>
@font-face{font-family:O;src:url(${font}) format("woff2");font-weight:800}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:750px;overflow:hidden;background:${d.bg};font-family:O,sans-serif;position:relative}
.fx{position:absolute;display:block}
img{position:absolute}
.rib{position:absolute;background:linear-gradient(90deg,#d98a2b,#FFB65C 50%,#d98a2b);box-shadow:0 0 30px #0006}
.rib.v{left:300px;top:0;bottom:0;width:70px}.rib.h{left:0;right:0;top:470px;height:70px;background:linear-gradient(180deg,#d98a2b,#FFB65C 50%,#d98a2b)}
.copy{position:absolute;left:70px;top:70px;max-width:620px}
.logo{position:relative;width:260px;height:52px}
.k{display:inline-block;margin-top:34px;padding:10px 20px;border-radius:999px;background:#0b1114cc;color:${d.accent};font-size:26px;letter-spacing:1px}
h1{margin-top:20px;color:#fff;font-size:96px;line-height:.95;letter-spacing:-2px;text-shadow:0 6px 30px #0007}
h1 span{color:${d.accent}}
.edge{position:absolute;inset:0;border-radius:0;box-shadow:inset 0 0 0 10px #ffffff14}
.chip{position:absolute;left:70px;bottom:64px;width:120px;height:88px;border-radius:16px;background:linear-gradient(135deg,#f6e2a8,#c79a3c 60%,#f6e2a8);box-shadow:inset 0 0 0 3px #0003}
.chip:before,.chip:after{content:"";position:absolute;left:14px;right:14px;height:3px;background:#0003;top:30px}.chip:after{top:56px}
</style></head><body>${d.fx()}${d.art}<div class="copy"><img class="logo" src="${logo}"><div><span class="k">${d.kicker}</span></div><h1>Cardbits<br><span>Gift Card</span></h1></div><div class="chip"></div><div class="edge"></div></body></html>`;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await browser.newPage({ viewport: { width: 1200, height: 750 } });
  for (const [id, d] of Object.entries(DESIGNS)) {
    await p.setContent(page(d));
    await p.waitForTimeout(150);
    const out = path.join(root, "site/assets/gift", `${id}.jpg`);
    await p.screenshot({ path: out, type: "jpeg", quality: 84 });
    console.log("wrote", out, fs.statSync(out).size);
  }
  await browser.close();
})();
