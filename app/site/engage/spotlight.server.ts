// Spotlight Mythic (Trevor, Dec 13 2026): "Let's swap to umbreon vmax, and keep EV for 100% for just today. Let's make
// this a 12 hour event starting at 6pm. We can put a timer by the umbreon while it's there."
//
// One timed swap in one pack's pool:
// - At startsAt the spotlight card (a free Card Shop single) joins the pack's pool as a published pool version, and the
//   pack's usual Mythic (`swapOut`) plus a few `hold` cards leave it, so the pack's EV sits near `aimEvPct` (100% for
//   Umbreon VMAX night) instead of the usual 98%. Held cards wait in Draft, locked, so no other pack or sale takes them.
// - The spotlight card is locked in the pool like the Grail Escape card (restockId "grail-escape:spotlight:<id>"): the
//   free Welcome Pack can't draw it, and no restock, Reshuffle, swap or shuffle moves it. Paid openings draw it normally.
// - While it runs, the pack's Target EV is paused (no hourly restock adds, swaps or Mythic refill in this pack), and the
//   value is restored at the end.
// - It ends at endsAt, or as soon as the card is pulled: the card (if still there) goes back to the Card Shop, the held
//   cards go back into the pool, and the Target EV comes back. Every step is a published pool version.
// - GET /api/drop carries a small `spotlight` view so the site shows a countdown next to the card wherever it is listed
//   (public/site/js/cardbit-site-drop.js). SITE_SPOTLIGHT=off turns it off; SITE_SPOTLIGHT=<json> replaces the event.
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { onceAcrossCopies } from "../core/lease.server";
import { ESCAPE_LOCK, ensureBaseline, evBand, evCountedPool, evPct, lockPack, recordVersion, refreshEvBoost, registerReservedCopies, removedTo, retailOf, spotlightLock } from "../core/restock.server";
import { refreshList } from "../core/pick-list.server";
import { isListPack, LIST_RULES, listMode } from "../store/pick-list";
import { displayName } from "./social/usernames.server";
import { boxPicture, sealedCutPicture } from "../core/box-cutout.server";

type Db = PrismaClient;
type Env = NodeJS.ProcessEnv;

export type SpotlightEvent = {
  id: string;
  packId: string;
  copyId: string; // the spotlight card (FOR_SALE, or DRAFT with fromDraft, when it starts)
  altCopyIds?: string[]; // other copies of the same item to use if copyId is no longer free
  /** A 2-hour chase may be a slab, a Card Shop single or a sealed item (Trevor, Dec 21 2026): take it from Drafts or the
   *  Card Shop, whichever it is in, and return it there. */
  anySource?: boolean;
  fromDraft?: boolean; // the card waits in Draft (not the Card Shop) and goes back to Draft at the end
  swapOut: string[]; // the pack's usual Mythic, held out for the event
  hold: string[]; // more pool cards held out so the EV sits near aimEvPct
  startsAt: string;
  endsAt: string;
  label: string;
  /** Box Hunt (Trevor, Dec 15 2026): instead of a hand-picked `hold` list, hold mid-value pool items worth at least the
   *  spotlight item when it starts, so the pack's EV stays where it was. Items worth minBits..maxBits that aren't locked,
   *  at most `maxShare` (default half) of any one product, products with the most copies first. `factor` (default 1.15)
   *  scales the value held: a one-copy item is drawn a little more often than a copy of a many-copy product (the box's
   *  five different products rule), measured Dec 15 2026 on the draft box pool (0.00220 vs 0.00196 per item). */
  autoHold?: { minBits: number; maxBits: number; maxShare?: number; factor?: number };
  /** Box Hunt (Trevor, Dec 15 2026 7:47 PM CT: "Turn auto restock on but keep the boxes in and EV in the normal range"):
   *  the pack keeps its Target EV, so the hourly restock, Auto-Fill and Reshuffle keep running. They never touch the
   *  locked box and leave it out of the EV they aim at, so the pack's own items stay in their usual band. */
  keepTargetEv?: boolean;
  /** Box Hunt rounds (Trevor, Dec 15 2026: "You can restock sold back booster boxes"): this round starts only once the
   *  round named here was FOUND and its box is back in Drafts, unowned (sold back), before the hunt ends. */
  after?: string;
  /** Box Hunt "live at once" (Trevor, Dec 20 2026: "only has 4-5 boxes at a time that are all different, that way we
   *  don't have to take out as many packs but it still has variety"): at most `max` boxes of this hunt (`group` = the
   *  hunt id) are in the pack at once, all different products; the rest wait in Drafts in list order and the next
   *  different one goes in when a box is pulled. */
  slots?: { group: string; max: number };
  /** false = no event bar above the packs (Trevor, Dec 21 2026, Team Rocket chase: "No need for a banner, just on the
   *  product show that there's a limited chase window"). The countdown line on the pack itself still shows. */
  bar?: false;
};

/** Umbreon VMAX night: Sun Dec 13 2026 6 PM CT to Mon Dec 14 6 AM CT in the Grail Pack. */
export const DEFAULT_EVENT: SpotlightEvent = {
  id: "umbreon-vmax-2026-12-13",
  packId: "grail",
  copyId: "cmxigp4mz000am83rxkd70oie", // Umbreon VMAX (Alternate Art Secret) 215/203, 221,125 Cardbits
  swapOut: ["cmxih2c5p001rne3qvjneunhu"], // Umbreon ex 161/131 (Grail's Mythic)
  // Two of Grail's three Mega Rayquaza ex 138/103 and the played Gengar Prime: Grail ~100.6% EV with Umbreon VMAX.
  hold: ["cmxdn4z4gn7e0sy3sit0hhz15", "cmx2m7m4900qxnv01c6xtvx6v", "cmxl9w96g01btp63r70jsz60g"],
  startsAt: "2026-12-14T00:00:00.000Z",
  endsAt: "2026-12-14T12:00:00.000Z",
  label: "12-Hour Mythic",
};

/** Double Mythic night (Trevor, Dec 13 2026: "can we run double mythics in the booster mystery box and keep the same EV
 *  for the sale?" / "maybe fossil & Gym"): a Gym Heroes booster joins the box next to its Fossil Mythic for the Pack Sale
 *  window. Fossil stays; one Roaring Skies, one Celestial Storm (one of each stays in), a Fates Collide, two Evolving
 *  Skies, a Guardians Rising and three Crown Zenith wait out the 12 hours so Gym Heroes adds no value (pool avg ~691 Cardbits
 *  a pack, live /api/store/state Dec 13 4:25 PM CT); 51 more mid-value packs then lower the average ~2.5% for the sale. */
export const BOX_DOUBLE_MYTHIC: SpotlightEvent = {
  id: "box-double-mythic-2026-12-13",
  packId: "booster-box",
  copyId: "cmxgjm9id000kqm3sr6yzl3rz", // Gym Heroes Booster Pack [Unlimited Edition], 42,695 Cardbits (Draft)
  altCopyIds: ["cmxgjm9hv000iqm3s520y6mx3"],
  fromDraft: true,
  swapOut: [],
  hold: [
    "cmxgzli9200b2l13s4g76p2r2", // Roaring Skies 10,395
    "cmxl9ju95015xp63sktuw2x7z", // Celestial Storm 8,995
    "cmxl9k7n6018op63qcl00jlxt", // XY Fates Collide 6,295
    "cmxl9l4cy018pp63rabyg79af", "cmxl9l4dd018rp63rpsukflk5", // Evolving Skies 4,895 x2
    "cmxl9kisu6i8mtc3q5lxe6zab", // Guardians Rising 3,995
    "cmxl9lv0c018rlc3rzz2raihv", "cmxl9lv0w018tlc3ro70oyze4", "cmxl9lv1d018vlc3rpmhhiboh", // Crown Zenith 2,995 x3
    // Pack Sale EV trim (Trevor 4:30 PM CT: "Lower about 2.5%"): 51 more packs worth 1,000-2,999 (at most half of any
    // product), so the box's average pack is ~2.5% below today while the box is 5% off.
    "cmxfn4v9y007emt3sxcuvrkps", "cmxfn55rj002kqy3sczg9jvdx", "cmxfn47l6002nro3rzbuzx9o9", "cmxfmsb88000uro3qxl41ux8b",
    "cmxhvh8qj007wpl3qzymp71np", "cmxfn2nk5007jo43si0bew9uk", "cmxfn1v9z7nkao83s41abfnzz", "cmxi15ihiuiutph3rn50az34x",
    "cmxfn25sk002wqy3qeoxcif5o", "cmxgf5c7s0005p63rvcgow58m", "cmxgjju7b0009o13rkdc6hkzu", "cmxgjkm9e000qsy3rk3irjps1",
    "cmxl9m48b016dp63s6mpy9i25", "cmxmem3af001ppa3rbkdvhdhu", "cmxmen063001rmh3ssapsdsk0", "cmxl9luxl018flc3r483349gs",
    "cmxi1fbvp008fld3swff5jhhw", "cmxl9ktdh0e5klc3qb39uwhs0", "cmxgjk94b0009sy3qvr5ss61z", "cmxl9jfz701rzoa3qn55hnpef",
    "cmxfn4va9007gmt3svv7rw8g8", "cmxfn55rx002mqy3sy6xnvaij", "cmxfn47lv002rro3rtr4gloyh", "cmxfmsb8h000wro3q0codx05r",
    "cmxhvh8qw007ypl3q18haehql", "cmxfn2nkn007lo43sqnb9q6gm", "cmxfn1vae7nkco83sibfleplj", "cmxi15ihuuiuvph3rl081q6q0",
    "cmxfn25sv002yqy3q91e8iszu", "cmxgf5c810007p63r60rxnmtq", "cmxgjju7m000bo13rvfsuwf7l", "cmxgjkm9o000ssy3rva40r7uk",
    "cmxl9m48r016fp63sbt1jv23h", "cmxmem3at001rpa3rvku80rvb", "cmxmen06e001tmh3sc8ael913", "cmxl9luxx018hlc3r9lrba4h0",
    "cmxi1fbw6008jld3svb79xqm7", "cmxl9kte40e5mlc3qtiutznfm", "cmxfn4vaj007imt3s3er3zdus", "cmxfn55sd002oqy3s5qv3buh0",
    "cmxfn47m6002tro3r8p3kmb47", "cmxfmsb8s000yro3qwoekhd9v", "cmxhvh8r90080pl3qz7ig8b8x", "cmxfn2nl0007no43sc6gqh4u0",
    "cmxfn1vav7nkeo83s7mj8c3rd", "cmxi15iiouiuzph3rnvyotzfh", "cmxfn25tk0032qy3qgyhldm9t", "cmxgf5c8p000dp63r3vnv35ts",
    "cmxgjju85000do13rded66pz2", "cmxgjkmac000ysy3rpzooefv4", "cmxl9m494016hp63snvecdn86",
    // Second trim (Trevor 6:05 PM CT "Trim another 2.5%"): a pre-6 PM restock added ~270 packs, so the first trim only
    // got back to the afternoon value. 54 more 1,000-4,999 packs (at most half of any product; held mid-event, holdMore).
    "cmxfn55st002qqy3sdbk86s5q", "cmxfn4var007kmt3s5j6pfzak", "cmxfn47mx002xro3r46n8oh9o", "cmxfmsb960010ro3q0jo2y4l0",
    "cmxhvh8ro0082pl3qtese8inw", "cmxfn2nl9007po43skdgzzf8b", "cmxfn1vb97nkgo83s5x8h7f1e", "cmxfn25rh002qqy3qdlwtfh0m",
    "cmxmen06z001vmh3s5woqa2ko", "cmxgf5c7i0003p63rsiikkn4t", "cmxgjkman0010sy3r1kab35yp", "cmxi15ii6uiuxph3r8jbbirzd",
    "cmxl9m49l016jp63s9ejtcobs", "cmxmem3b5001tpa3rcpsbh9ap", "cmxgjju8j000fo13rf05e7haa", "cmxl9luyg018jlc3rbwjrq35a",
    "cmxgjk94k000bsy3ql52p68sc", "cmxi1fbwh008lld3s25aa6cgj", "cmxl9kteh0e5olc3qgi9lhdmm", "cmxfn55t8002sqy3s2f69xhfn",
    "cmxfn4vb2007mmt3sutx4lqxx", "cmxfn47o50033ro3rba84ejzo", "cmxfmsb9i0012ro3qev0foq0a", "cmxhvh8rz0084pl3ql6yt3rv1",
    "cmxfn2nm1007vo43sdzhekhz3", "cmxfn1vbl7nkio83svas12mp0", "cmxfn25rw002sqy3qkz5u3k3d", "cmxmen07c001xmh3s4lz32fd3",
    "cmxgf5c890009p63r4c5kc0rn", "cmxgjkmb20012sy3rh6zzcnvn", "cmxi15ij0uiv1ph3rkg5xf1pi", "cmxl9m4a1016lp63sqxz0r327",
    "cmxmem3bl001vpa3re9540luz", "cmxgzedw18cfbl13qauly9aos", "cmxl9luyz018llc3rbpn5ybqm", "cmxfn55tm002uqy3s9oixm034",
    "cmxfn4vbj007qmt3s2avyxsxm", "cmxfn47om0035ro3rmlbu5j9g", "cmxfmsb9r0014ro3qqnglidut", "cmxhvh8sd0086pl3qday8rmda",
    "cmxfn2nmd007xo43skybfjkfi", "cmxfn1vc07nkko83so4zx7h8j", "cmxfn25t70030qy3q1u6bnvkf", "cmxmen07m001zmh3s0dvyu4os",
    "cmxgf5c9o000np63r4e6ny8pd", "cmxgjkmbb0014sy3re3vo5ode", "cmxi15ijfuiv3ph3r4bt4ujn4", "cmxl9m4ag016np63sik39jx6k",
    "cmxmem3c2001xpa3r4wa6xk4i", "cmxfn55tx002wqy3sk4aiy071", "cmxfn4vch007wmt3sh8klvg46", "cmxfn47pd0039ro3r3yrjo4a0",
    "cmxfmsba00016ro3qdz7r3x7w", "cmxhvh8sq0088pl3qrk8jctet",
  ],
  startsAt: "2026-12-14T00:00:00.000Z",
  endsAt: "2026-12-14T12:00:00.000Z",
  label: "12-Hour Mythic",
};

const KEY = "cardbit-site:spotlight:";
const lockOf = (e: SpotlightEvent) => spotlightLock(e.packId, e.id);
/** The most a chase may add to a list pack (EV points of the full list). The list takes back everything over CHASE_EV_MAX by
 *  picking lower-valued cards while the chase is in; more than this would strip its good cards. */
export const LIST_CHASE_MAX_PTS = 10;
const holdLockOf = (e: SpotlightEvent) => ESCAPE_LOCK + "spotlight-hold:" + e.id;
const ACTOR = "system:spotlight";
const SHOW_ENDED_MS = 2 * 60 * 60_000;

/** Box Hunt (Trevor, Dec 15 2026: "pull entire booster boxes as a big legendary or mythic hit"): a few whole sealed
 *  booster boxes join the Booster Mystery Box for a set window, one spotlight per box (each ends on its own when
 *  pulled). Built from SITE_BOX_HUNT = {"copyIds":["…","…"],"startsAt":"…","endsAt":"…","label":"Box Hunt"} so
 *  staff pick the boxes (free Draft copies) without a code change. autoHold keeps the box's EV where it was. */
export function boxHuntEvents(env: Env = process.env): SpotlightEvent[] {
  const raw = env.SITE_BOX_HUNT?.trim();
  if (!raw || raw === "off") return [];
  // Several chases in one night (Trevor, Dec 21 2026: "schedule a couple more throughout the night"): a JSON list runs
  // each one in its own pack and window.
  if (raw.startsWith("[")) {
    try { return (JSON.parse(raw) as object[]).flatMap((x) => boxHuntEvents({ ...env, SITE_BOX_HUNT: JSON.stringify(x) })); } catch { return []; }
  }
  try {
    const v = JSON.parse(raw) as { id?: string; packId?: string; copyIds?: string[]; startsAt?: string; endsAt?: string; label?: string; minHoldBits?: number; maxHoldBits?: number };
    if (!Array.isArray(v.copyIds) || !v.startsAt || !v.endsAt) return [];
    const id = v.id || "box-hunt-" + v.startsAt.slice(0, 10);
    const keep = (v as { keepTargetEv?: boolean }).keepTargetEv !== false;
    const rounds = Math.max(1, Math.min(10, Number((v as { rounds?: number }).rounds) || 6));
    // Pack Chase (Trevor, Dec 18 2026: "a base set booster pack chase in the Booster Mystery Box ... a short 2 hour
    // window"): holdValue keeps restocks running AND holds mid-value packs worth about the chase item while it's in, so
    // the box's EV stays where it was (the hourly fix only adds, so it can't make room for a ~96,000 Cardbit pack).
    const holdValue = (v as { holdValue?: boolean }).holdValue === true;
    const liveAtOnce = Math.max(0, Math.min(20, Math.floor(Number((v as { liveAtOnce?: number }).liveAtOnce) || 0)));
    return v.copyIds.filter((c) => typeof c === "string" && c).flatMap((copyId, i) =>
      Array.from({ length: rounds }, (_, k): SpotlightEvent => ({
        id: k ? `${id}-${i + 1}-r${k + 1}` : `${id}-${i + 1}`, packId: v.packId || "booster-box", copyId, fromDraft: true, swapOut: [], hold: [],
        // With restocks running (keepTargetEv) the pack's own EV fix makes room for the box; no extra holds.
        ...(!keep || holdValue ? { autoHold: { minBits: v.minHoldBits ?? 1_000, maxBits: v.maxHoldBits ?? 4_999, maxShare: 0.5 } } : {}),
        startsAt: v.startsAt!, endsAt: v.endsAt!, label: v.label || "Box Hunt",
        ...(keep ? { keepTargetEv: true } : {}),
        ...((v as { bar?: boolean }).bar === false ? { bar: false as const, anySource: true } : {}),
        ...(liveAtOnce ? { slots: { group: id, max: liveAtOnce } } : {}),
        ...(k ? { after: k === 1 ? `${id}-${i + 1}` : `${id}-${i + 1}-r${k}` } : {}),
      })));
  } catch { return []; }
}

const validEvent = (e: SpotlightEvent | null | undefined): SpotlightEvent | null =>
  e && e.id && e.packId && e.copyId && Array.isArray(e.swapOut) && Array.isArray(e.hold) && Date.parse(e.startsAt) < Date.parse(e.endsAt) ? { ...e, label: e.label || "Limited Time" } : null;

/** Every spotlight event (several can run at once, in different packs). SITE_SPOTLIGHT=off: none; =<json object or
 *  array>: replaces the built-in list. */
export function spotlightEvents(env: Env = process.env): SpotlightEvent[] {
  const raw = env.SITE_SPOTLIGHT?.trim();
  if (raw === "off") return [];
  if (raw && (raw.startsWith("{") || raw.startsWith("["))) {
    try {
      const v = JSON.parse(raw) as SpotlightEvent | SpotlightEvent[];
      return [...(Array.isArray(v) ? v : [v]).map(validEvent).filter((e): e is SpotlightEvent => !!e), ...boxHuntEvents(env)];
    } catch { return []; }
  }
  return [DEFAULT_EVENT, BOX_DOUBLE_MYTHIC, ...boxHuntEvents(env)];
}
export const spotlightEvent = (env: Env = process.env): SpotlightEvent | null => spotlightEvents(env)[0] ?? null;

/** Copies a scheduled or running spotlight is going to use: automatic slab placement leaves them where they are. */
export const reservedCopyIds = (now = new Date(), env: Env = process.env) =>
  new Set(spotlightEvents(env).filter((e) => Date.parse(e.endsAt) > now.getTime()).flatMap((e) => [e.copyId, ...(e.altCopyIds ?? [])]));
registerReservedCopies(() => reservedCopyIds());

export type SpotlightStatus = "LIVE" | "FOUND" | "ENDED" | "CANCELED" | "SKIPPED";
export type SpotlightState = {
  id: string;
  status: SpotlightStatus;
  packId: string;
  copyId: string;
  fromDraft?: boolean;
  heldIds: string[];
  prevTargetEvPct: number | null;
  startsAt: string;
  endsAt: string;
  endedAt?: string;
  foundBy?: string | null;
  note?: string;
  card: { name: string; set: string; number: string; printingKey: string; valueBits: number; kind?: string; sealedType?: string | null; image?: string | null };
};

/** Another spotlight running now in the same pack (Box Hunt runs one per box), so the Target EV is paused once and
 *  only comes back when the last of them ends. */
async function otherLive(db: Pick<Db, "appValue">, packId: string, id: string): Promise<SpotlightState[]> {
  const rows = await db.appValue.findMany({ where: { key: { startsWith: KEY } } });
  const out: SpotlightState[] = [];
  for (const r of rows) {
    try { const s = JSON.parse(r.value) as SpotlightState; if (s.id !== id && s.status === "LIVE" && s.packId === packId) out.push(s); } catch { /* skip */ }
  }
  return out;
}

/** Pool items to hold out so the spotlight item adds no value (autoHold). Pure: picks from `pool` (value per item). */
export function pickAutoHold(pool: { id: string; key: string; v: number }[], targetBits: number, o: { minBits: number; maxBits: number; maxShare?: number }, heldBefore: Map<string, number> = new Map()) {
  const share = o.maxShare ?? 0.5;
  const groups = new Map<string, { id: string; v: number }[]>();
  // The share cap counts copies other running spotlights already hold out (Box Hunt: one spotlight per box).
  const total = new Map<string, number>(heldBefore);
  for (const c of pool) total.set(c.key, (total.get(c.key) ?? 0) + 1);
  for (const c of pool) if (c.v >= o.minBits && c.v <= o.maxBits) (groups.get(c.key) ?? groups.set(c.key, []).get(c.key)!).push(c);
  const queues = [...groups.entries()].map(([key, list]) => ({ key, list: list.sort((a, b) => a.id.localeCompare(b.id)), cap: Math.floor((total.get(key) ?? 0) * share) - (heldBefore.get(key) ?? 0), took: 0 }))
    .filter((q) => q.cap > 0).sort((a, b) => b.cap - a.cap || a.key.localeCompare(b.key));
  const out: string[] = [];
  let sum = 0;
  while (sum < targetBits) {
    let moved = false;
    for (const q of queues) {
      if (sum >= targetBits) break;
      if (q.took >= q.cap || q.took >= q.list.length) continue;
      const c = q.list[q.took++];
      out.push(c.id); sum += c.v; moved = true;
    }
    if (!moved) break;
  }
  return { ids: out, bits: sum };
}

async function readState(db: Pick<Db, "appValue">, id: string): Promise<SpotlightState | null> {
  const row = await db.appValue.findUnique({ where: { key: KEY + id } });
  if (!row) return null;
  try { return JSON.parse(row.value) as SpotlightState; } catch { return null; }
}

/** Start the event: card in, Mythic + holds out (to Draft, locked), Target EV paused. Once (AppValue row is the guard). */
export async function startSpotlight(db: Db, e: SpotlightEvent, now = new Date()): Promise<SpotlightState | null> {
  const pack = await db.sitePack.findUnique({ where: { id: e.packId } });
  if (!pack) return null;
  // A list pack that isn't selling from its list yet: the chase waits (nothing is written).
  const list = isListPack(pack.id, process.env, now) ? LIST_RULES[pack.id] : null;
  if (list && listMode(pack.id, process.env, now) !== "on") return null;
  return db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    // Asked again under the pack lock (Trevor, Dec 25 2026: "only have one of each at a time"): when a slow run and the
    // next one overlap, both can see a free slot before either box is in. Nothing is written, so this box waits its turn.
    if (!(await slotFree(tx as unknown as Db, e))) return null;
    const created = await tx.appValue.create({ data: { key: KEY + e.id, value: JSON.stringify({ id: e.id, status: "STARTING" }) } }).then(() => true, () => false);
    if (!created) return null;
    const from = e.fromDraft ? "DRAFT" : "FOR_SALE";
    const ids = [e.copyId, ...(e.altCopyIds ?? [])];
    const free = await tx.siteCopy.findMany({ where: { id: { in: ids }, status: e.anySource ? { in: ["DRAFT", "FOR_SALE"] } : from, ownerId: null, packId: null, orderId: null, restockId: null } });
    const c = ids.map((id) => free.find((f) => f.id === id)).find((f) => !!f) ?? null;
    const skip = async (note: string) => {
      const s = { id: e.id, status: "SKIPPED", note } as unknown as SpotlightState;
      await tx.appValue.update({ where: { key: KEY + e.id }, data: { value: JSON.stringify(s) } });
      console.warn(`[spotlight] ${e.id} skipped: ${note}`);
      return s;
    };
    if (!c) return skip(e.fromDraft ? "card is not a free Draft copy" : "card is not a free Card Shop single");
    if (list) {
      const pts = (100 * ((await retailOf(tx as unknown as Db, [c]))[0] ?? 0)) / (list.size * pack.priceBits);
      if (!(pts <= LIST_CHASE_MAX_PTS)) return skip(`worth ${Math.round(pts * 10) / 10} EV points of the ${pack.title} list (limit ${LIST_CHASE_MAX_PTS})`);
    }
    const prev = await ensureBaseline(tx, pack.id, ACTOR);
    const version = prev.version! + 1;
    await tx.siteCopy.update({ where: { id: c.id }, data: { status: "POOLED", packId: pack.id, restockId: lockOf(e), autoRestock: false } });
    await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: "POOLED", actor: ACTOR, reason: `restock v${version}: ${e.label} added to ${pack.id} pool until ${e.endsAt}` } });
    const cValue = (await retailOf(tx as unknown as Db, [c]))[0] ?? 0;
    let outIds = [...e.swapOut, ...e.hold];
    if (e.autoHold && cValue > 0) {
      const free = await tx.siteCopy.findMany({ where: { status: "POOLED", packId: pack.id, ownerId: null, restockId: null }, select: { id: true, printingKey: true, condition: true, retailBits: true } });
      const vals = await retailOf(tx as unknown as Db, free);
      const others = await tx.siteCopy.groupBy({ by: ["printingKey"], where: { status: "DRAFT", packId: null, restockId: { startsWith: ESCAPE_LOCK + "spotlight-hold:" } }, _count: { _all: true } });
      const before = new Map(others.map((o) => [o.printingKey, o._count._all]));
      outIds = [...outIds, ...pickAutoHold(free.map((f, i) => ({ id: f.id, key: f.printingKey, v: vals[i] ?? 0 })), Math.round(cValue * (e.autoHold.factor ?? 1.15)), e.autoHold, before).ids];
    }
    const out = await tx.siteCopy.findMany({ where: { id: { in: outIds }, status: "POOLED", packId: pack.id, ownerId: null } });
    const held: string[] = [];
    for (const h of out) {
      const n = await tx.siteCopy.updateMany({ where: { id: h.id, status: "POOLED", packId: pack.id, ownerId: null }, data: { status: "DRAFT", packId: null, restockId: holdLockOf(e) } });
      if (n.count !== 1) continue;
      held.push(h.id);
      await tx.siteCopyEvent.create({ data: { copyId: h.id, fromStatus: "POOLED", toStatus: "DRAFT", actor: ACTOR, reason: `restock v${version}: held out of ${pack.id} for ${e.label} (back at ${e.endsAt})` } });
    }
    await recordVersion(tx, pack, version, [c], held, null, { actor: ACTOR, note: e.label, auto: true, event: true });
    if (!e.keepTargetEv) await tx.sitePack.update({ where: { id: pack.id }, data: { targetEvPct: null } });
    // A second spotlight in the same pack finds the Target EV already paused: it keeps the first one's saved value.
    const prevTarget = e.keepTargetEv ? null : pack.targetEvPct ?? (await otherLive(tx as unknown as Db, pack.id, e.id)).find((o) => o.prevTargetEvPct != null)?.prevTargetEvPct ?? null;
    const s: SpotlightState = {
      id: e.id, status: "LIVE", packId: pack.id, copyId: c.id, ...((e.anySource ? c.status === "DRAFT" : e.fromDraft) ? { fromDraft: true } : {}), heldIds: held, prevTargetEvPct: prevTarget,
      startsAt: now.toISOString(), endsAt: e.endsAt,
      card: { name: c.name, set: c.setName, number: c.number, printingKey: c.printingKey, valueBits: cValue, kind: c.kind, sealedType: c.sealedType, image: c.image },
    };
    await tx.appValue.update({ where: { key: KEY + e.id }, data: { value: JSON.stringify(s) } });
    console.log(`[spotlight] ${e.id} live in ${pack.id}: ${c.name} (held ${held.length})`);
    return s;
  }, { timeout: 20_000 });
}

/** End it: card (if still in the pool) back to the Card Shop, held cards back in, Target EV restored. Runs once. */
async function finish(db: Db, e: SpotlightEvent, s: SpotlightState, now: Date, why: "time" | "gone" | "staff") {
  const pack = await db.sitePack.findUnique({ where: { id: s.packId } });
  if (!pack) return s;
  return db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    const cur = await readState(tx as unknown as Db, s.id);
    if (!cur || cur.status !== "LIVE") return cur ?? s;
    const prev = await ensureBaseline(tx, pack.id, ACTOR);
    const version = prev.version! + 1;
    const removed: string[] = [];
    const c = await tx.siteCopy.findUnique({ where: { id: s.copyId } });
    if (c && c.status === "POOLED" && c.packId === pack.id && c.restockId === lockOf(e)) {
      const to = s.fromDraft ? "DRAFT" : removedTo(c);
      await tx.siteCopy.update({ where: { id: c.id }, data: { status: to, packId: null, restockId: null } });
      await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "POOLED", toStatus: to, actor: ACTOR, reason: `restock v${version}: ${e.label} ended, removed from ${pack.id} pool` } });
      removed.push(c.id);
    }
    const back: SiteCopy[] = [];
    for (const id of s.heldIds) {
      const n = await tx.siteCopy.updateMany({ where: { id, status: "DRAFT", packId: null, ownerId: null, restockId: holdLockOf(e) }, data: { status: "POOLED", packId: pack.id, restockId: null } });
      if (n.count !== 1) continue;
      const h = await tx.siteCopy.findUnique({ where: { id } });
      if (h) back.push(h);
      await tx.siteCopyEvent.create({ data: { copyId: id, fromStatus: "DRAFT", toStatus: "POOLED", actor: ACTOR, reason: `restock v${version}: back in ${pack.id} after ${e.label}` } });
    }
    if (removed.length || back.length) await recordVersion(tx, pack, version, back, removed, null, { actor: ACTOR, note: e.label + " Ended", auto: true, event: true });
    // Restore the Target EV only if nobody changed it during the event, and only once no other spotlight in this pack
    // is still running (Box Hunt: one spotlight per box).
    const p = await tx.sitePack.findUnique({ where: { id: pack.id }, select: { targetEvPct: true } });
    const stillRunning = (await otherLive(tx as unknown as Db, pack.id, s.id)).length > 0;
    if (!stillRunning && p?.targetEvPct == null && s.prevTargetEvPct != null) await tx.sitePack.update({ where: { id: pack.id }, data: { targetEvPct: s.prevTargetEvPct } });
    let next: SpotlightState;
    if (removed.length || why === "time" || why === "staff") next = { ...s, status: removed.length ? "ENDED" : "CANCELED", endedAt: now.toISOString() };
    else next = { ...s, status: "CANCELED", endedAt: now.toISOString() };
    if (!removed.length && c?.openingId) {
      const o = await tx.siteOpening.findUnique({ where: { id: c.openingId }, select: { customerId: true, demo: true, packId: true } });
      if (o && !o.demo && o.packId === pack.id) next = { ...next, status: "FOUND", foundBy: o.customerId };
    }
    await tx.appValue.update({ where: { key: KEY + s.id }, data: { value: JSON.stringify(next) } });
    console.log(`[spotlight] ${s.id} ${next.status.toLowerCase()} (${why}); ${back.length} held cards back`);
    return next;
  }, { timeout: 20_000 });
}

/** Hold cards added to the event's list after it started (Trevor, Dec 13 2026 6:05 PM CT: trim the box another 2.5% mid-
 *  sale). Same lock and Draft wait as the first holds; they come back with the rest at the end. */
async function holdMore(db: Db, e: SpotlightEvent, s: SpotlightState) {
  const want = [...e.swapOut, ...e.hold].filter((id) => !s.heldIds.includes(id));
  if (!want.length) return s;
  const pooled = await db.siteCopy.count({ where: { id: { in: want }, status: "POOLED", packId: s.packId, ownerId: null } });
  if (!pooled) return s;
  const pack = await db.sitePack.findUnique({ where: { id: s.packId } });
  if (!pack) return s;
  return db.$transaction(async (tx) => {
    await lockPack(tx, pack.id);
    const cur = await readState(tx as unknown as Db, s.id);
    if (!cur || cur.status !== "LIVE") return cur ?? s;
    const out = await tx.siteCopy.findMany({ where: { id: { in: want.filter((id) => !cur.heldIds.includes(id)) }, status: "POOLED", packId: pack.id, ownerId: null } });
    if (!out.length) return cur;
    const prev = await ensureBaseline(tx, pack.id, ACTOR);
    const version = prev.version! + 1;
    const held: string[] = [];
    for (const h of out) {
      const n = await tx.siteCopy.updateMany({ where: { id: h.id, status: "POOLED", packId: pack.id, ownerId: null }, data: { status: "DRAFT", packId: null, restockId: holdLockOf(e) } });
      if (n.count !== 1) continue;
      held.push(h.id);
      await tx.siteCopyEvent.create({ data: { copyId: h.id, fromStatus: "POOLED", toStatus: "DRAFT", actor: ACTOR, reason: `restock v${version}: held out of ${pack.id} for ${e.label} (back at ${e.endsAt})` } });
    }
    if (!held.length) return cur;
    await recordVersion(tx, pack, version, [], held, null, { actor: ACTOR, note: e.label, auto: true, event: true });
    const next: SpotlightState = { ...cur, heldIds: [...cur.heldIds, ...held] };
    await tx.appValue.update({ where: { key: KEY + s.id }, data: { value: JSON.stringify(next) } });
    console.log(`[spotlight] ${e.id} held ${held.length} more`);
    return next;
  }, { timeout: 20_000 });
}

/** True when the pack's whole pool (boxes included) plus this item stays at or under the top of its EV band. */
async function absorbs(db: Db, e: SpotlightEvent) {
  const pack = await db.sitePack.findUnique({ where: { id: e.packId } });
  const band = pack ? evBand(pack) : null;
  if (!pack || !band) return false;
  const pool = await db.siteCopy.findMany({ where: { packId: pack.id, status: "POOLED", ...evCountedPool() }, select: { printingKey: true, condition: true, retailBits: true } });
  const item = await db.siteCopy.findUnique({ where: { id: e.copyId }, select: { printingKey: true, condition: true, retailBits: true } });
  if (!item) return false;
  const [vals, [v]] = await Promise.all([retailOf(db, pool), retailOf(db, [item])]);
  const ev = evPct(vals.reduce<number>((a, x) => a + (x ?? 0), 0) + (v ?? 0), pool.length + 1, pack);
  return ev != null && ev <= band.hi;
}

/** A box of a "live at once" hunt may go in: fewer than `max` of the hunt's boxes are in now, and none of them is the
 *  same product (same name). */
export async function slotFree(db: Pick<Db, "appValue" | "siteCopy">, e: SpotlightEvent) {
  if (!e.slots) return true;
  const rows = await db.appValue.findMany({ where: { key: { startsWith: KEY + e.slots.group + "-" } } });
  const live: SpotlightState[] = [];
  for (const r of rows) {
    try { const x = JSON.parse(r.value) as SpotlightState; if (x.status === "LIVE" && x.id !== e.id) live.push(x); } catch { /* skip */ }
  }
  if (live.length >= e.slots.max) return false;
  const me = await db.siteCopy.findUnique({ where: { id: e.copyId }, select: { name: true } });
  const name = (me?.name ?? "").trim().toLowerCase();
  return !live.some((x) => (x.card?.name ?? "").trim().toLowerCase() === name);
}

async function tickOne(db: Db, e: SpotlightEvent, now: Date) {
  let s = await readState(db, e.id);
  const start = Date.parse(e.startsAt), end = Date.parse(e.endsAt);
  if (!s && e.after) {
    // A later round waits (no state written) until the round before was pulled and its box was sold back to Drafts.
    const prev = await readState(db, e.after);
    if (!prev || prev.status !== "FOUND") return null;
    const free = await db.siteCopy.count({ where: { id: e.copyId, status: "DRAFT", ownerId: null, packId: null, orderId: null, restockId: null } });
    if (!free) return null;
    // Coordinator/Trevor Dec 15 2026: a sold-back box rejoins only when the pack can absorb it inside its EV band.
    if (!(await absorbs(db, e))) return null;
  }
  if (!s && e.slots && now.getTime() >= start && now.getTime() < end - 60_000 && !(await slotFree(db, e))) return null;
  if (!s && now.getTime() >= start && now.getTime() < end - 60_000) s = await startSpotlight(db, e, now);
  if (!s || s.status !== "LIVE") return s;
  const c = await db.siteCopy.findUnique({ where: { id: s.copyId }, select: { status: true, packId: true, restockId: true } });
  const stillIn = c && c.status === "POOLED" && c.packId === s.packId && c.restockId === lockOf(e);
  if (!stillIn) return finish(db, e, s, now, "gone");
  // Started before keepTargetEv (Dec 15 2026 hunt): give the pack its saved Target EV back now so restocks run.
  if (e.keepTargetEv && s.prevTargetEvPct != null) {
    const saved = s.prevTargetEvPct;
    await db.sitePack.updateMany({ where: { id: s.packId, targetEvPct: null }, data: { targetEvPct: saved } });
    s = { ...s, prevTargetEvPct: null };
    await db.appValue.update({ where: { key: KEY + s.id }, data: { value: JSON.stringify(s) } });
    console.log(`[spotlight] ${e.id} Target EV ${saved} restored (restocks run during ${e.label})`);
  }
  if (now.getTime() >= end) return finish(db, e, s, now, "time");
  return holdMore(db, e, s);
}

/** Runs every event; returns the first event's state (one event per call in tests). */
export async function spotlightTick(db: Db, now = new Date(), env: Env = process.env) {
  const out: (SpotlightState | null)[] = [];
  for (const e of spotlightEvents(env)) {
    try {
      const was = (await readState(db, e.id))?.status;
      const s = await tickOne(db, e, now);
      // A chase just went in or came out: raise or drop its pack's EV range now, before the next automatic Reshuffle.
      if (s && s.status !== was && (s.status === "LIVE" || was === "LIVE")) {
        await refreshEvBoost(db, true);
        // A list pack makes room for the chase (or takes it back) right away, not at its clock's next run.
        if (isListPack(s.packId, env, now)) await refreshList(db, s.packId, { now });
      }
      out.push(s);
    } catch (err) { console.error(`[spotlight] ${e.id} tick failed`, (err as Error).message); out.push(null); }
  }
  return out[0] ?? null;
}

/** Staff: end the running spotlight(s) now (all, or the one named). Returns the first ended state. */
export async function endSpotlightNow(db: Db, now = new Date(), env: Env = process.env, id?: string) {
  let first: SpotlightState | null = null;
  for (const e of spotlightEvents(env)) {
    if (id && e.id !== id) continue;
    const s = await readState(db, e.id);
    const r = !s || s.status !== "LIVE" ? s : await finish(db, e, s, now, "staff");
    if (r !== s) {
      await refreshEvBoost(db, true);
      if (isListPack(e.packId, env, now)) await refreshList(db, e.packId, { now });
    }
    first ??= r;
  }
  return first;
}

export async function spotlightStaffView(db: Db, env: Env = process.env) {
  const events = spotlightEvents(env);
  const all = await Promise.all(events.map(async (e) => ({ event: e, state: await readState(db, e.id) })));
  return { event: all[0]?.event ?? null, state: all[0]?.state ?? null, events: all };
}

export type SpotlightView = {
  id: string; state: "live" | "found" | "ended";
  packSlug: string; label: string;
  chase?: true; // a timed chase shown on its pack only (countdown line on the pack, any kind of item)
  card: { name: string; number: string; set: string; valueBits: number; kind?: string; sealedType?: string | null; image?: string | null };
  endsAt: string; foundBy: string | null;
};

/** The picture beside a chase's timer on its pack page: a slab's own render, a sealed product cut out of its white
 *  square, or the card. */
async function chasePicture(db: Db, s: SpotlightState): Promise<string | null> {
  const card = s.card!;
  if (card.kind === "slab") {
    const c = await db.siteCopy.findUnique({ where: { id: s.copyId }, select: { renderFront: true, photos: true } });
    const photo = Array.isArray(c?.photos) && typeof c.photos[0] === "string" ? c.photos[0] : null;
    return c?.renderFront?.replace(/\/still\.png$/, "/still.webp") ?? photo ?? card.image ?? null;
  }
  return sealedCutPicture(card.image ?? null, card.kind);
}

async function viewOne(db: Db, e: SpotlightEvent, now: Date): Promise<SpotlightView | null> {
  const s = await readState(db, e.id);
  if (!s || !s.card) return null;
  if (s.status !== "LIVE" && s.status !== "FOUND") return null;
  if (s.status === "FOUND" && (!s.endedAt || now.getTime() - Date.parse(s.endedAt) > SHOW_ENDED_MS)) return null;
  const chase = e.bar === false;
  const pic = chase ? await chasePicture(db, s) : null;
  return {
    id: s.id,
    state: s.status === "LIVE" ? "live" : "found",
    packSlug: s.packId,
    label: e.label,
    ...(chase ? { chase: true as const } : {}),
    card: { name: s.card.name, number: s.card.number, set: s.card.set, valueBits: s.card.valueBits, ...(s.card.kind && s.card.kind !== "card" ? { kind: s.card.kind, sealedType: s.card.sealedType ?? null, image: boxPicture(s.card.image ?? null, s.card.kind, s.card.sealedType, s.card.name) } : {}), ...(pic ? { image: pic } : {}) },
    endsAt: s.endsAt,
    foundBy: s.status === "FOUND" && s.foundBy ? await displayName(db, s.foundBy) : null,
  };
}

/** Every spotlight showing now (live, or found in the last 2 hours). */
export async function spotlightViews(db: Db, now = new Date(), env: Env = process.env): Promise<SpotlightView[]> {
  const v = await Promise.all(spotlightEvents(env).map((e) => viewOne(db, e, now)));
  return v.filter((x): x is SpotlightView => !!x);
}

/** The first spotlight showing now (the original single `spotlight` field of /api/drop). */
export async function spotlightView(db: Db, now = new Date(), env: Env = process.env): Promise<SpotlightView | null> {
  return (await spotlightViews(db, now, env))[0] ?? null;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
export function startSpotlightClock(db: Db) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || !spotlightEvents().length) return;
  const tick = () => {
    if (running) return;
    running = true;
    void onceAcrossCopies(db, "spotlight", 20_000, () => spotlightTick(db))
      .catch((err) => console.error("[spotlight] tick failed", (err as Error).message))
      .finally(() => (running = false));
  };
  setTimeout(tick, 30_000).unref?.();
  timer = setInterval(tick, 20_000);
  timer.unref?.();
}
