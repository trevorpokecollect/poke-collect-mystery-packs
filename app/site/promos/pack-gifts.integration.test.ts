// Gift Packs (Trevor, Dec 12 2026): a collector spends Cardbits on a pack a friend opens.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import {
  MAX_OPEN,
  PackGiftError,
  cancelPackGift,
  deliverPackGift,
  expirePackGifts,
  giftSwapChoices,
  isGiftToken,
  newGiftToken,
  openPackGift,
  parsePackGiftForm,
  sendPackGift,
  type PackGiftInput,
} from "./pack-gifts.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const form = (o: Record<string, string | undefined>) => ({ get: (k: string) => o[k] ?? null });
const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof PackGiftError ? e.code : String(e);
  }
  return "ok";
};

describe("gift pack rules", () => {
  it("makes 24-character link tokens", () => {
    const t = newGiftToken();
    expect(isGiftToken(t)).toBe(true);
    expect(isGiftToken(t.toLowerCase())).toBe(false);
    expect(isGiftToken("GIFT-ABCD")).toBe(false);
  });
  it("checks the form: who it's for is explicit", () => {
    const req = randomUUID();
    expect(parsePackGiftForm(form({ pack: "gold", price: "3500", from_name: " Sam <b> ", message: "hi\u0007 <script>", request_id: req }))).toMatchObject({
      packId: "gold",
      priceBits: 3500,
      fromName: "Sam b",
      recipientEmail: null,
      message: "hi script",
    });
    expect(parsePackGiftForm(form({ pack: "gold", price: "3500", from_name: "Sam", send_to: "email", recipient_email: "Ash@Example.com", request_id: req })).recipientEmail).toBe("ash@example.com");
    // A typed email is ignored unless "Email It to Them" is picked; the link mode keeps its own name field.
    expect(parsePackGiftForm(form({ pack: "gold", price: "3500", from_name: "Sam", send_to: "link", recipient_email: "a@b.co", recipient_name_link: "Riley", request_id: req }))).toMatchObject({ sendTo: "link", recipientEmail: null, recipientName: "Riley" });
    expect(parsePackGiftForm(form({ pack: "gold", price: "3500", from_name: "Sam", send_to: "friend", friend: "cmabcdefghij12", recipient_name: "x", request_id: req }))).toMatchObject({ sendTo: "friend", friendId: "cmabcdefghij12", recipientName: null, recipientEmail: null });
    for (const bad of [{ price: "3500", from_name: "x" }, { pack: "gold", price: "0", from_name: "x" }, { pack: "gold", price: "3500", from_name: "" }, { pack: "gold", price: "3500", from_name: "x", send_to: "email", recipient_email: "nope" }, { pack: "gold", price: "3500", from_name: "x", send_to: "email" }, { pack: "gold", price: "3500", from_name: "x", send_to: "friend" }])
      expect(() => parsePackGiftForm(form({ request_id: req, ...bad }))).toThrow(PackGiftError);
    expect(() => parsePackGiftForm(form({ pack: "gold", price: "3500", from_name: "x", request_id: "1" }))).toThrow(PackGiftError);
  });
});

describe.skipIf(!url)("gift packs", () => {
  const card = (eventKey: string, quantity: number, name: string) => ({
    eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Test Set", number: "1/100",
    name, finish: "Holofoil", language: "English", condition: "Near Mint",
  });
  const wipe = async () => {
    await db.sitePackGift.deleteMany();
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@gp.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteNotice.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteBlock.deleteMany({ where: { OR: [{ blockerId: { in: ids } }, { blockedId: { in: ids } }] } });
    await db.siteFriend.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } });
    await db.siteRequest.deleteMany();
    await db.siteOpeningFair.deleteMany();
    await db.siteFairSeed.deleteMany();
    await db.siteOpening.deleteMany();
    await db.sitePrice.deleteMany();
    await db.siteCopyEvent.deleteMany();
    await db.siteRestock.deleteMany();
    await db.siteCopy.deleteMany();
    await db.siteIntakeReceipt.deleteMany();
    await db.siteLedger.deleteMany();
    await db.siteWallet.deleteMany();
    await db.siteTopup.deleteMany({ where: { billingZip: "99998" } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@gp.test" } } });
  };
  let n = 0;
  const person = async (age = true) => {
    const c = await db.siteCustomer.create({ data: { email: `p${++n}-${randomUUID().slice(0, 6)}@gp.test` } });
    if (age) await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const topUp = async (customerId: string, bits: number) => {
    const t = await db.siteTopup.create({ data: { customerId, baseBits: bits, bonusBits: 0, cents: bits, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99998" } });
    await postLedger(db, { customerId, delta: bits, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base`, ref: t.id });
  };
  const stock = async (packId: string, price: number, copies = 4) => {
    await receiveSiteIntake(db, card(`gp:${randomUUID()}`, copies, `Mon ${packId}`));
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId } });
    for (const c of await db.siteCopy.findMany({ where: { packId }, distinct: ["printingKey", "condition"] })) {
      const k = priceKey(c.printingKey, c.condition);
      await db.sitePrice.upsert({ where: { printingKey: k }, create: { printingKey: k, retailBits: 300, buybackBits: 240 }, update: {} });
    }
    await db.sitePack.update({ where: { id: packId }, data: { active: true, priceBits: price, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  };
  const input = (o: Partial<PackGiftInput> = {}): PackGiftInput => ({ packId: "gold", sendTo: "email", friendId: null, priceBits: 3500, fromName: "Sam", recipientName: "Ash", recipientEmail: "ash@gp.test", message: "Good luck!", requestId: randomUUID(), ...o });
  let packsBefore: { id: string; active: boolean; priceBits: number; cardsPerPack: number }[] = [];

  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    packsBefore = await db.sitePack.findMany({ select: { id: true, active: true, priceBits: true, cardsPerPack: true } });
  });
  beforeEach(async () => {
    await wipe();
    delete process.env.SITE_GIFT_PACKS;
    await db.sitePack.updateMany({ data: { active: false } });
  });
  afterAll(async () => {
    await wipe();
    for (const p of packsBefore) await db.sitePack.update({ where: { id: p.id }, data: { active: p.active, priceBits: p.priceBits, cardsPerPack: p.cardsPerPack } });
    await db.$disconnect();
  });

  it("charges the buyer once, replays return the same gift, and the friend opens it once", async () => {
    await stock("gold", 3500);
    const buyer = await person();
    await topUp(buyer.id, 5000);
    const g = input();
    const sent = await sendPackGift(db, buyer, g);
    expect(sent.replay).toBe(false);
    expect(await balanceOf(db, buyer.id)).toBe(1500);
    const again = await sendPackGift(db, buyer, g);
    expect(again).toMatchObject({ replay: true, gift: { id: sent.gift.id } });
    expect(await balanceOf(db, buyer.id)).toBe(1500);

    const friend = await person();
    expect(await balanceOf(db, friend.id)).toBe(0);
    const opened = await openPackGift(db, friend, sent.gift.token);
    expect(opened).toMatchObject({ replay: false, returnedBits: 0 });
    const opening = await db.siteOpening.findUniqueOrThrow({ where: { id: opened.openingId } });
    expect(opening.customerId).toBe(friend.id);
    expect(await db.siteCopy.count({ where: { ownerId: friend.id } })).toBe(1);
    expect(await balanceOf(db, friend.id)).toBe(0); // no second charge, no Cardbits to the friend
    // Refresh / double tap: same opening, nothing new.
    expect(await openPackGift(db, friend, sent.gift.token)).toMatchObject({ openingId: opened.openingId, replay: true });
    expect(await db.siteOpening.count({ where: { customerId: friend.id } })).toBe(1);
    // A second person and the buyer can't open it; it can't be canceled now.
    expect(await code(openPackGift(db, await person(), sent.gift.token))).toBe("already_opened");
    expect(await code(cancelPackGift(db, buyer.id, sent.gift.id))).toBe("not_active");
    expect(await balanceOf(db, buyer.id)).toBe(1500);
  });

  it("refuses without a first top-up, without enough Cardbits, without 18+, and the buyer's own link", async () => {
    await stock("gold", 3500);
    const free = await person();
    await postLedger(db, { customerId: free.id, delta: 5000, kind: "BONUS", idempotencyKey: `bonus:${free.id}` });
    expect(await code(sendPackGift(db, free, input()))).toBe("topup_required");
    const poor = await person();
    await topUp(poor.id, 1000);
    expect(await code(sendPackGift(db, poor, input()))).toBe("insufficient_bits");
    expect(await db.sitePackGift.count()).toBe(0);
    const buyer = await person();
    await topUp(buyer.id, 4000);
    expect(await code(sendPackGift(db, buyer, input({ priceBits: 3000 })))).toBe("catalog_changed");
    const { gift } = await sendPackGift(db, buyer, input());
    expect(await code(openPackGift(db, buyer, gift.token))).toBe("own_gift");
    expect(await code(openPackGift(db, await person(false), gift.token))).toBe("AGE_REQUIRED");
    process.env.SITE_GIFT_PACKS = "off";
    expect(await code(sendPackGift(db, buyer, input()))).toBe("off");
  });

  it("caps unopened gifts per buyer", async () => {
    await stock("cobalt", 100, 2);
    const buyer = await person();
    await topUp(buyer.id, 5000);
    for (let i = 0; i < MAX_OPEN; i++) await sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 100 }));
    expect(await code(sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 100 })))).toBe("too_many");
    expect(await balanceOf(db, buyer.id)).toBe(5000 - MAX_OPEN * 100);
  });

  it("when the pack sells out, the friend picks one at or under the price and the rest goes back", async () => {
    await stock("gold", 3500, 1);
    await stock("cobalt", 1000, 3);
    await stock("amethyst", 5000, 3);
    const buyer = await person();
    await topUp(buyer.id, 3500);
    const { gift } = await sendPackGift(db, buyer, input());
    await db.siteCopy.updateMany({ where: { packId: "gold" }, data: { status: "FOR_SALE", packId: null } }); // gold sells out
    const friend = await person();
    expect(await code(openPackGift(db, friend, gift.token))).toBe("gift_pack_gone");
    expect((await giftSwapChoices(db, 3500)).map((p) => p.id)).toEqual(["cobalt"]);
    expect(await code(openPackGift(db, friend, gift.token, "amethyst"))).toBe("too_pricey");
    const r = await openPackGift(db, friend, gift.token, "cobalt");
    expect(r.returnedBits).toBe(2500);
    expect(await balanceOf(db, buyer.id)).toBe(2500);
    expect(await db.sitePackGift.findUniqueOrThrow({ where: { id: gift.id } })).toMatchObject({ status: "OPENED", openedPackId: "cobalt", returnedBits: 2500 });
    expect((await db.siteOpening.findUniqueOrThrow({ where: { id: r.openingId } })).priceBits).toBe(1000);
  });

  it("honors the gifted pack after a price rise and charges nobody the difference", async () => {
    await stock("cobalt", 1000, 2);
    const buyer = await person();
    await topUp(buyer.id, 1000);
    const { gift } = await sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 1000 }));
    await db.sitePack.update({ where: { id: "cobalt" }, data: { priceBits: 1500 } });
    const friend = await person();
    const r = await openPackGift(db, friend, gift.token);
    expect(r.returnedBits).toBe(0);
    expect(await balanceOf(db, buyer.id)).toBe(0);
    expect(await balanceOf(db, friend.id)).toBe(0);
  });

  it("cancel and expiry return the Cardbits once", async () => {
    await stock("cobalt", 1000, 3);
    const buyer = await person();
    await topUp(buyer.id, 2000);
    const a = (await sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 1000 }))).gift;
    const b = (await sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 1000 }))).gift;
    expect(await balanceOf(db, buyer.id)).toBe(0);
    expect((await cancelPackGift(db, buyer.id, a.id)).returnedBits).toBe(1000);
    expect(await code(cancelPackGift(db, buyer.id, a.id))).toBe("not_active");
    expect(await code(cancelPackGift(db, (await person()).id, b.id))).toBe("not_found");
    expect(await code(openPackGift(db, await person(), a.token))).toBe("canceled");
    const later = new Date(Date.now() + 31 * 86_400_000);
    expect(await code(openPackGift(db, await person(), b.token, null, later))).toBe("expired");
    expect(await expirePackGifts(db, later)).toEqual({ due: 1, expired: 1 });
    expect(await expirePackGifts(db, later)).toEqual({ due: 0, expired: 0 });
    expect(await balanceOf(db, buyer.id)).toBe(2000);
    expect(await db.siteLedger.count({ where: { customerId: buyer.id, kind: "PACK", delta: { gt: 0 } } })).toBe(2);
  });

  it("two people opening at the same moment: exactly one gets the pack", async () => {
    await stock("cobalt", 1000, 3);
    const buyer = await person();
    await topUp(buyer.id, 1000);
    const { gift } = await sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 1000 }));
    const [x, y] = [await person(), await person()];
    const results = await Promise.all([code(openPackGift(db, x, gift.token)), code(openPackGift(db, y, gift.token))]);
    expect(results.sort()).toEqual(["already_opened", "ok"]);
    expect(await db.siteOpening.count()).toBe(1);
  });

  it("emails the link once and keeps it out of the outbox", async () => {
    await stock("cobalt", 1000, 1);
    const buyer = await person();
    await topUp(buyer.id, 1000);
    const { gift } = await sendPackGift(db, buyer, input({ packId: "cobalt", priceBits: 1000 }));
    const sent: string[] = [];
    await deliverPackGift(db, gift.id, "https://cardbit.com", async (_g, _t, link) => void sent.push(link));
    await deliverPackGift(db, gift.id, "https://cardbit.com", async (_g, _t, link) => void sent.push(link));
    expect(sent).toEqual([`https://cardbit.com/gift/${gift.token}`]);
    expect((await db.sitePackGift.findUniqueOrThrow({ where: { id: gift.id } })).sentAt).not.toBeNull();
  });

  it("sends to a Cardbit friend: their account only, a bell notice, and an email to their account", async () => {
    await stock("gold", 3500);
    const buyer = await person();
    await topUp(buyer.id, 8000);
    const friend = await db.siteCustomer.update({ where: { id: (await person()).id }, data: { username: `fr${n}x${randomUUID().slice(0, 4)}` } });
    const stranger = await person();
    await topUp(stranger.id, 5000);
    const pair = buyer.id < friend.id ? { aId: buyer.id, bId: friend.id } : { aId: friend.id, bId: buyer.id };
    const row = await db.siteFriend.create({ data: { ...pair, requesterId: buyer.id, status: "accepted", acceptedAt: new Date() } });
    // Not a friend (a pending request or someone else's friendship) can't be picked.
    const pend = await db.siteFriend.create({ data: { ...(buyer.id < stranger.id ? { aId: buyer.id, bId: stranger.id } : { aId: stranger.id, bId: buyer.id }), requesterId: buyer.id, status: "pending" } });
    expect(await code(sendPackGift(db, buyer, input({ sendTo: "friend", friendId: pend.id })))).toBe("not_friend");
    expect(await code(sendPackGift(db, stranger, input({ sendTo: "friend", friendId: row.id })))).toBe("not_friend");
    expect(await balanceOf(db, buyer.id)).toBe(8000);

    const { gift } = await sendPackGift(db, buyer, input({ sendTo: "friend", friendId: row.id, recipientName: null, recipientEmail: null }));
    expect(gift).toMatchObject({ recipientId: friend.id, recipientName: friend.username, recipientEmail: null });
    expect(await balanceOf(db, buyer.id)).toBe(4500);
    const notice = await db.siteNotice.findFirstOrThrow({ where: { customerId: friend.id } });
    expect(notice.href).toBe(`/gift/${gift.token}`);
    const mail: string[] = [];
    await deliverPackGift(db, gift.id, "https://cardbit.com", async (_g, _t, _l, to) => void mail.push(to));
    expect(mail).toEqual([friend.email]);

    expect(await code(openPackGift(db, stranger, gift.token))).toBe("not_yours");
    expect(await code(openPackGift(db, buyer, gift.token))).toBe("own_gift");
    const opened = await openPackGift(db, friend, gift.token);
    expect(opened.replay).toBe(false);
    expect((await db.siteOpening.findUniqueOrThrow({ where: { id: opened.openingId } })).customerId).toBe(friend.id);

    // Blocked after friending: can't send.
    await db.siteBlock.create({ data: { blockerId: friend.id, blockedId: buyer.id } });
    expect(await code(sendPackGift(db, buyer, input({ sendTo: "friend", friendId: row.id })))).toBe("not_friend");
  });
});
