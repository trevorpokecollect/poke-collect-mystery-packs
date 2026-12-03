# Cardbit Latch wrapper layers — Chase pack source

Exported 2026-12-03 from `Cardbit-Wrapper-Studio/Master/Cardbit-Motion-Layers.ora` (the approved master; `motion.json` + `stack.xml`). Source files were only read.

- Every layer PNG is a full **1684 × 3040** transparent RGBA canvas, registered to the same top-left origin as the fronts. Composite with source-over in `order` (01 = back … highest = front).
- Verified: compositing 01→last for each edition reproduces the approved front **pixel-exact** (max channel diff 0) for all five editions.
- bbox = alpha bounds `[x0, y0, x1, y1]` in canvas px, x1/y1 exclusive.
- **Contact shadows:** the master has no standalone shadow layer. The soft ground/contact shadow under Latch's feet is in `*-shadow-contact-and-print-light.png` (also carries the printed rim light; fade it on lift with the foil). Hand/card contact shading sits inside each `jaw-front-*` layer.
- **Foil:** `*-foil-rebuilt.png` is the foil with everything behind Latch, the cards and the jaws reconstructed, so it holds no Latch pixels.
- Gold and Japanese have only a right foreground jaw — their screen-left hand is empty and is part of `latch-printed`. Wildcard has three separate card layers; Booster's fan is one prop.
- `anchors.json` per edition gives the grip/contact anchor points from the master.

| File | Edition | Order | Layer role | bbox |
| --- | --- | --- | --- | --- |
| `mystery/mystery-00-front-composite.png` | mystery | 00 | Approved full composited front (copy of Fronts/Cardbit-Mystery-Edition.png); layer recomposite max channel diff 0, 0 px differ by >2 | [0, 0, 1684, 3040] |
| `mystery/mystery-01-foil-rebuilt.png` | mystery | 01 | Foil + edition lettering; area behind Latch/cards/jaws rebuilt (no Latch pixels) | [0, 0, 1684, 3040] |
| `mystery/mystery-02-latch-printed.png` | mystery | 02 | Printed Latch body, arms, empty hands and rear jaws | [258, 1362, 1363, 2633] |
| `mystery/mystery-03-latch-cyan-tile.png` | mystery | 03 | Detached cyan tile (Latch antenna/corner tile) | [822, 1340, 997, 1511] |
| `mystery/mystery-04-card-mystery-packet.png` | mystery | 04 | Featured card / prop: Holographic mystery pack | [816, 1718, 1431, 2493] |
| `mystery/mystery-05-jaw-front-left.png` | mystery | 05 | Screen-left foreground gripping jaw incl. its contact shading | [834, 2022, 985, 2155] |
| `mystery/mystery-06-jaw-front-right.png` | mystery | 06 | Screen-right foreground gripping jaw incl. its contact shading | [1210, 2196, 1367, 2349] |
| `mystery/mystery-07-shadow-contact-and-print-light.png` | mystery | 07 | Ground/contact shadow under feet + printed rim light around Latch (fade on lift) | [76, 1264, 1613, 2718] |
| `mystery/mystery-08-cardbit-logo-shared.png` | mystery | 08 | Shared approved horizontal cardbit logo (same on all five) | [266, 466, 1418, 696] |
| `booster/booster-00-front-composite.png` | booster | 00 | Approved full composited front (copy of Fronts/Cardbit-Booster-Edition.png); layer recomposite max channel diff 0, 0 px differ by >2 | [0, 0, 1684, 3040] |
| `booster/booster-01-foil-rebuilt.png` | booster | 01 | Foil + edition lettering; area behind Latch/cards/jaws rebuilt (no Latch pixels) | [0, 0, 1684, 3040] |
| `booster/booster-02-latch-printed.png` | booster | 02 | Printed Latch body, arms, empty hands and rear jaws | [292, 1384, 1299, 2637] |
| `booster/booster-03-latch-cyan-tile.png` | booster | 03 | Detached cyan tile (Latch antenna/corner tile) | [882, 1358, 1041, 1495] |
| `booster/booster-04-card-blue-card-fan.png` | booster | 04 | Featured card / prop: Blue booster card fan | [594, 1814, 1421, 2359] |
| `booster/booster-05-jaw-front-left.png` | booster | 05 | Screen-left foreground gripping jaw incl. its contact shading | [666, 2192, 831, 2363] |
| `booster/booster-06-jaw-front-right.png` | booster | 06 | Screen-right foreground gripping jaw incl. its contact shading | [1086, 2190, 1251, 2351] |
| `booster/booster-07-shadow-contact-and-print-light.png` | booster | 07 | Ground/contact shadow under feet + printed rim light around Latch (fade on lift) | [76, 1264, 1613, 2718] |
| `booster/booster-08-cardbit-logo-shared.png` | booster | 08 | Shared approved horizontal cardbit logo (same on all five) | [266, 466, 1418, 696] |
| `gold/gold-00-front-composite.png` | gold | 00 | Approved full composited front (copy of Fronts/Cardbit-Gold-Edition.png); layer recomposite max channel diff 0, 0 px differ by >2 | [0, 0, 1684, 3040] |
| `gold/gold-01-foil-rebuilt.png` | gold | 01 | Foil + edition lettering; area behind Latch/cards/jaws rebuilt (no Latch pixels) | [0, 0, 1684, 3040] |
| `gold/gold-02-latch-printed.png` | gold | 02 | Printed Latch body, arms, empty hands and rear jaws | [242, 1398, 1205, 2641] |
| `gold/gold-03-latch-cyan-tile.png` | gold | 03 | Detached cyan tile (Latch antenna/corner tile) | [806, 1370, 957, 1531] |
| `gold/gold-04-card-gold-featured-card.png` | gold | 04 | Featured card / prop: Featured gold card | [892, 1454, 1435, 2087] |
| `gold/gold-05-jaw-front-right.png` | gold | 05 | Screen-right foreground gripping jaw incl. its contact shading | [1050, 1992, 1213, 2155] |
| `gold/gold-06-shadow-contact-and-print-light.png` | gold | 06 | Ground/contact shadow under feet + printed rim light around Latch (fade on lift) | [76, 1264, 1613, 2718] |
| `gold/gold-07-cardbit-logo-shared.png` | gold | 07 | Shared approved horizontal cardbit logo (same on all five) | [266, 466, 1418, 696] |
| `japanese/japanese-00-front-composite.png` | japanese | 00 | Approved full composited front (copy of Fronts/Cardbit-Japanese-Edition.png); layer recomposite max channel diff 0, 0 px differ by >2 | [0, 0, 1684, 3040] |
| `japanese/japanese-01-foil-rebuilt.png` | japanese | 01 | Foil + edition lettering; area behind Latch/cards/jaws rebuilt (no Latch pixels) | [0, 0, 1684, 3040] |
| `japanese/japanese-02-latch-printed.png` | japanese | 02 | Printed Latch body, arms, empty hands and rear jaws | [286, 1500, 1399, 2637] |
| `japanese/japanese-03-latch-cyan-tile.png` | japanese | 03 | Detached cyan tile (Latch antenna/corner tile) | [858, 1464, 1031, 1637] |
| `japanese/japanese-04-card-crimson-featured-card.png` | japanese | 04 | Featured card / prop: Featured crimson card | [1020, 1670, 1417, 2163] |
| `japanese/japanese-05-jaw-front-right.png` | japanese | 05 | Screen-right foreground gripping jaw incl. its contact shading | [1170, 2062, 1373, 2219] |
| `japanese/japanese-06-shadow-contact-and-print-light.png` | japanese | 06 | Ground/contact shadow under feet + printed rim light around Latch (fade on lift) | [76, 1264, 1613, 2718] |
| `japanese/japanese-07-cardbit-logo-shared.png` | japanese | 07 | Shared approved horizontal cardbit logo (same on all five) | [266, 466, 1418, 696] |
| `wildcard/wildcard-00-front-composite.png` | wildcard | 00 | Approved full composited front (copy of Fronts/Cardbit-Wildcard-Edition.png); layer recomposite max channel diff 0, 0 px differ by >2 | [0, 0, 1684, 3040] |
| `wildcard/wildcard-01-foil-rebuilt.png` | wildcard | 01 | Foil + edition lettering; area behind Latch/cards/jaws rebuilt (no Latch pixels) | [0, 0, 1684, 3040] |
| `wildcard/wildcard-02-latch-printed.png` | wildcard | 02 | Printed Latch body, arms, empty hands and rear jaws | [322, 1676, 1375, 2639] |
| `wildcard/wildcard-03-latch-cyan-tile.png` | wildcard | 03 | Detached cyan tile (Latch antenna/corner tile) | [1024, 1702, 1151, 1815] |
| `wildcard/wildcard-04-card-magenta-card.png` | wildcard | 04 | Featured card / prop: Magenta card | [333, 1403, 662, 1788] |
| `wildcard/wildcard-05-card-cyan-floating-card.png` | wildcard | 05 | Featured card / prop: Floating cyan card | [695, 1311, 1044, 1674] |
| `wildcard/wildcard-06-card-lime-card.png` | wildcard | 06 | Featured card / prop: Lime card | [1119, 1453, 1442, 1820] |
| `wildcard/wildcard-07-jaw-front-left.png` | wildcard | 07 | Screen-left foreground gripping jaw incl. its contact shading | [344, 1690, 477, 1871] |
| `wildcard/wildcard-08-jaw-front-right.png` | wildcard | 08 | Screen-right foreground gripping jaw incl. its contact shading | [1256, 1736, 1381, 1905] |
| `wildcard/wildcard-09-shadow-contact-and-print-light.png` | wildcard | 09 | Ground/contact shadow under feet + printed rim light around Latch (fade on lift) | [76, 1264, 1612, 2718] |
| `wildcard/wildcard-10-cardbit-logo-shared.png` | wildcard | 10 | Shared approved horizontal cardbit logo (same on all five) | [266, 466, 1418, 696] |

## Reference (not registered to the canvas)

| File | Size | Notes |
| --- | --- | --- |
| `reference/latch-03-character-sheet.png` | 1254 × 1254 | "03 / LATCH" character sheet (from Downloads, `ChatGPT Image Nov 21, 2026, 07_59_04 PM.png`) |
| `reference/cardbit-mystery-pack-collection.png` | 1774 × 887 | `Cardbit Mystery Pack Collection.png` from Downloads |
| `reference/cardbit-digital-brand-reference.jpg` | 1500 × 978 | Digital Brand Reference (logo, wordmark, emblem, five Latch poses) from Downloads |
