/**
 * cardbit.com/hits: Shipped Hits wall (Trevor, Dec 13 2026: "save these images and crop them into squares, and add a
 * border around them so they look clean so that we can make a page on the website to show peoples shipped hits").
 *
 * Every photo comes from a Mail Day Reward (promos/mailday.server.ts). Collectors agree there that Cardbit may share
 * the photo with their Cardbit username, so the page only ever shows the shown username (never a real name, city or
 * email). Staff crop each photo square with the packing slip's name and address left out, then add a row here.
 *
 * Each row names the delivered shipment; the page reads the username, the cards and the delivery date from it, so a
 * username change shows up on its own. A row whose shipment is missing or not delivered is skipped.
 * Image files: public/site/img/hits/<last 8 of shipment id>-480.webp and -1080.webp (the packing slip code), plus
 * -240 and -360 thumbnails made from the 1080 (Dec 20 2026, Trevor: "the pictures load pretty slow"). ?v= is the
 * file's sha256 prefix for 480/1080; the thumbnails carry the 1080's (checked in hits.test.ts).
 */
/** src: automatic Mail Day photos (mailday-auto.server.ts) are served from the database instead of public/. */
export type HitSize = 240 | 360 | 480 | 1080;
export const HIT_SIZES: HitSize[] = [240, 360, 480, 1080];
export type ShippedHit = { shipmentId: string; v480: string; v1080: string; alt: string; src?: Record<HitSize, string> };

export const SHIPPED_HITS: ShippedHit[] = [
  { shipmentId: "cmxbulpybeh78li3qnjl9b4qh", v480: "8931625213", v1080: "b9aa8ff123", alt: "Japanese Charizard and Team Rocket's Mewtwo ex in top loaders" },
  { shipmentId: "cmxbvdpq1nishqt3sxwlf1u1v", v480: "9b469aa947", v1080: "43de401448", alt: "Charizard ex from Scarlet & Violet 151 in a top loader" },
  { shipmentId: "cmxc8o92v000ilx3rgw1j4av6", v480: "fe06d4c3f6", v1080: "381365c8b3", alt: "Base Set Gyarados holo in a top loader" },
  { shipmentId: "cmxbw73s4yggcqt3qdtfc40lo", v480: "ebf658bbe9", v1080: "e2eae8efba", alt: "Arceus VSTAR gold card" },
];

export const hitCode = (shipmentId: string) => shipmentId.slice(-8);
export const hitImage = (h: ShippedHit, size: HitSize) =>
  h.src ? h.src[size] : `/site/img/hits/${hitCode(h.shipmentId)}-${size}.webp?v=${size === 480 ? h.v480 : h.v1080}`;
/** srcset of the small sizes only (the 1080 is for the full-size view). */
export const hitSrcset = (h: ShippedHit, sizes: HitSize[] = [240, 360, 480]) => sizes.map((s) => `${hitImage(h, s)} ${s}w`).join(", ");

/** "Charizard ex - 183/165 · Holofoil (SV: Scarlet & Violet 151)" -> "Charizard ex - 183/165". */
export const shortCardName = (title: string) => title.split(" · ")[0].trim();
