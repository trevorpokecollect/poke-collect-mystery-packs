// Link-preview banners (Open Graph / X cards) for cardbit.com: 1200x630 PNGs in public/site/share/.
// Run after changing brand or pack art:  node scripts/site/share-banners.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // pre-installed globally; not a repo dependency
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
const assets = join(repo, 'public/site/assets');
const out = join(repo, 'public/site/share');
mkdirSync(out, { recursive: true });
const data = (f) => `data:${f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.png') ? 'image/png' : 'image/webp'};base64,${readFileSync(join(assets, f)).toString('base64')}`;

export const PACKS = [
  { id: 'cobalt', name: 'Mystery', art: 'cardbit-mystery-edition.webp', glow: '#8a5cff', line: 'One Pokémon Card per Pack' },
  { id: 'prism', name: 'Booster', art: 'cardbit-booster-edition.webp', glow: '#2f7bff', line: 'Five Pokémon Cards per Pack' },
  { id: 'gold', name: 'Gold', art: 'cardbit-gold-edition.webp', glow: '#e3b341', line: 'One Pokémon Card per Pack' },
  { id: 'ember', name: 'Japanese', art: 'cardbit-japanese-edition.webp', glow: '#ff4a4a', line: 'One Japanese Pokémon Card per Pack' },
  { id: 'amethyst', name: 'Wildcard', art: 'cardbit-wildcard-edition.webp', glow: '#b45cff', line: 'One Pokémon Card per Pack' },
  { id: 'chase', name: 'Chase', art: 'cardbit-chase-edition.webp', glow: '#ff3b5c', line: 'One Chase Card per Pack' },
  { id: 'collector', name: 'Collector', art: 'cardbit-collector-edition.webp', glow: '#3ee0a5', line: 'One Card per Pack' },
  { id: 'bit', name: 'Bit', art: 'cardbit-bit-edition.webp', glow: '#ffb65c', line: 'One Card per Pack' },
];

const css = `
@font-face{font-family:Outfit;src:url(${data('cardbit-outfit-800-latin.woff2')}) format('woff2');font-weight:800}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#0b1214;font-family:Outfit,system-ui,sans-serif;color:#f6faf9}
.wrap{position:relative;width:1200px;height:630px;background:radial-gradient(900px 600px at 82% 55%,var(--glow,#00e6e1)33,transparent 60%),radial-gradient(700px 500px at 0% 0%,#0f3a3d,transparent 70%),linear-gradient(135deg,#0d181b,#101828 60%,#0b1013)}
.grid{position:absolute;inset:0;background-image:linear-gradient(#ffffff08 1px,transparent 1px),linear-gradient(90deg,#ffffff08 1px,transparent 1px);background-size:48px 48px;mask-image:linear-gradient(90deg,#000 0%,transparent 70%)}
.copy{position:absolute;left:72px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center;gap:26px}
.lockup{width:300px}
h1{font-size:68px;line-height:1.02;letter-spacing:-.01em}
h1 span{color:#2cefed}
p{font-size:28px;line-height:1.25;color:#c9d7d8}
.url{display:inline-flex;align-self:flex-start;align-items:center;gap:10px;padding:12px 20px;border-radius:999px;background:#00e6e1;color:#082022;font-size:24px}
.stage{position:absolute;right:0;top:0;width:620px;height:630px}
.pack{position:absolute;width:200px;filter:drop-shadow(0 24px 30px #000a)}
.hero{position:absolute;width:300px;right:150px;top:46px;filter:drop-shadow(0 30px 40px #000c) drop-shadow(0 0 60px var(--glow))}
.latch{position:absolute;width:200px;right:40px;bottom:-6px;filter:drop-shadow(0 18px 24px #000b)}
`;

const fan = () => {
  const spots = [[-14, 30, 120], [-7, 120, 80], [0, 215, 60], [7, 310, 80], [14, 400, 120]];
  return PACKS.slice(0, 5).map((p, i) => `<img class="pack" src="${data(p.art)}" style="left:${spots[i][1]}px;top:${spots[i][2]}px;transform:rotate(${spots[i][0]}deg);z-index:${i === 2 ? 5 : 5 - Math.abs(2 - i)}">`).join('');
};

const page = ({ glow, title, sub, stage }) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<div class="wrap" style="--glow:${glow}"><div class="grid"></div>
<div class="copy"><img class="lockup" src="${data('cardbit-brand-lockup.webp')}" alt=""><h1>${title}</h1><p>${sub}</p><span class="url">cardbit.com</span></div>
<div class="stage">${stage}</div></div></body></html>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
async function shot(name, html) {
  await tab.setContent(html, { waitUntil: 'load' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: join(out, name), type: 'png' });
  console.log('wrote', name);
}
// ONLY=holiday-box node scripts/site/share-banners.mjs -> just that banner.
const only = process.env.ONLY;
const want = (id) => !only || only === id;
if (want('home')) await shot('cardbit-share.png', page({ glow: '#00e6e1', title: 'Digital Packs.<br><span>Pokémon Cards You Own.</span>', sub: 'Open Packs Online, Then Vault, Ship or Sell Back Your Pull.', stage: fan() }));
for (const p of PACKS.filter(p => want(p.id)))
  await shot(`cardbit-share-${p.id}.png`, page({ glow: p.glow, title: `${p.name}<br><span>Edition Pack</span>`, sub: `${p.line}. Open It Online, Then Vault, Ship or Sell Back Your Pull.`, stage: `<img class="hero" src="${data(p.art)}" alt=""><img class="latch" src="${data('cardbit-latch-cheer.webp')}" alt="">` }));
// Holiday Mystery Box (Dec 2026): the box product art alone (Trevor took Latch off the box art, Dec 7).
if (want('holiday-box'))
  await shot('cardbit-share-holiday-box.png', page({ glow: '#ff5a5f', title: 'Holiday<br><span>Mystery Box</span>', sub: 'One Graded Slab, Sealed Product or Single per Box. Open It Online, Then Vault, Ship or Sell Back.', stage: `<img class="hero" src="${data('cardbit-latch-pack-holiday-box.webp')}" alt="" style="width:340px;right:140px;top:40px">` }));
// Grail Pack (Dec 11 2026): limited one-card pack replacing the Chase Pack.
if (want('grail'))
  await shot('cardbit-share-grail.png', page({ glow: '#b58cff', title: 'Grail<br><span>Edition Pack</span>', sub: 'One Grail Card per Pack, for a Limited Time. Open It Online, Then Vault, Ship or Sell Back.', stage: `<img class="hero" src="${data('cardbit-latch-pack-grail.webp')}" alt=""><img class="latch" src="${data('cardbit-latch-cheer.webp')}" alt="">` }));
// Slab Pack (Dec 8 2026): one graded slab per pack.
if (want('slab'))
  await shot('cardbit-share-slab.png', page({ glow: '#8fd8ff', title: 'Slab<br><span>Edition Pack</span>', sub: 'One Graded Slab per Pack. Open It Online and Watch It Spin in 3D.', stage: `<img class="hero" src="${data('cardbit-latch-pack-slab.webp')}" alt=""><img class="latch" src="${data('cardbit-latch-cheer.webp')}" alt="">` }));
// Booster Mystery Box (Dec 8 2026): five sealed booster packs per box.
if (want('booster-box'))
  await shot('cardbit-share-booster-box.png', page({ glow: '#45e3ec', title: 'Booster<br><span>Mystery Box</span>', sub: 'Five Different Sealed Booster Packs per Box. Open It Online, Then Ship Them Home or Sell Back.', stage: `<img class="hero" src="${data('cardbit-latch-pack-booster-box.webp')}" alt="" style="width:400px;right:70px;top:-120px">` }));
// Monday Madness (Dec 27 2026): five different items per box, sold on Mondays only.
if (want('madness-box'))
  await shot('cardbit-share-madness-box.png', page({ glow: '#a855ff', title: 'Monday<br><span>Madness</span>', sub: '5 Items In Every Box: Graded Slabs, Singles or Sealed Products. Only on Mondays.', stage: `<img class="hero" src="${data('cardbit-latch-pack-madness-box.webp')}" alt="" style="width:400px;right:70px;top:-50px">` }));
// Friday Five (Dec 30 2026): five singles per pack, sold on Fridays only.
if (want('friday-five'))
  await shot('cardbit-share-friday-five.png', page({ glow: '#ff7a1a', title: 'Friday<br><span>Five</span>', sub: '5 Cards In Every Pack, Pulled From Across the Site. Only on Fridays.', stage: `<img class="hero" src="${data('cardbit-latch-pack-friday-five.webp')}" alt=""><img class="latch" src="${data('cardbit-latch-cheer.webp')}" alt="">` }));
// Emerald Pack (Jan 2 2027), in the Collector Pack's place.
if (want('emerald'))
  await shot('cardbit-share-emerald.png', page({ glow: '#1fe06a', title: 'Emerald<br><span>Edition Pack</span>', sub: 'One Card per Pack. Open It Online, Then Vault, Ship or Sell Back Your Pull.', stage: `<img class="hero" src="${data('cardbit-latch-pack-emerald.webp')}" alt=""><img class="latch" src="${data('cardbit-latch-cheer.webp')}" alt="">` }));
// Pixel, Crown, Sapphire and Vintage (Jan 2 2027): their pages already pointed at these files, which were never made.
for (const p of [
  { id: 'pixel', name: 'Pixel', glow: '#ff3da8', line: 'One Pokémon Card per Pack' },
  { id: 'crown', name: 'Crown', glow: '#e3b341', line: 'One Premium Pokémon Card per Pack' },
  { id: 'sapphire', name: 'Sapphire', glow: '#2f7bff', line: 'One English Pokémon Card per Pack' },
  { id: 'vintage', name: 'Vintage', glow: '#d9a066', line: 'One Vintage Pokémon Card per Pack' },
].filter((p) => want(p.id)))
  await shot(`cardbit-share-${p.id}.png`, page({ glow: p.glow, title: `${p.name}<br><span>Edition Pack</span>`, sub: `${p.line}. Open It Online, Then Vault, Ship or Sell Back Your Pull.`, stage: `<img class="hero" src="${data(`cardbit-latch-pack-${p.id}.webp`)}" alt=""><img class="latch" src="${data('cardbit-latch-cheer.webp')}" alt="">` }));
await browser.close();
