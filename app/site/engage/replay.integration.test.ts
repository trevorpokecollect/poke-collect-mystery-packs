// Rip Replays (Trevor, Dec 12 2026): one public replay link per opening that plays the stored cards again.
// Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { countReplayView, replayLink, replayStatus, replayTokenForOpening, replayView, stopReplay } from "./replay.server";
import { replayPage } from "./replay-page.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ORIGIN = "https://cardbit.com";
const env = {} as Record<string, string | undefined>;

const wipe = async () => {
  await db.siteReplay.deleteMany();
  await db.siteOpeningFair.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteOpening.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@replay.test" } } });
};

describe.skipIf(!url)("Rip Replays", () => {
  let me: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  let n = 0;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    me = await db.siteCustomer.create({ data: { email: "me@replay.test" } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  const copy = async (name: string, retail: number) => {
    const key = `rp:${++n}`;
    await receiveSiteIntake(db, { eventKey: key, quantity: 1, title: `${name} - ${n}/100`, game: "pokemon", setName: "Test Set", number: `${n}/100`, name, finish: "Holofoil", language: "English", condition: "Near Mint" });
    const c = await db.siteCopy.findFirstOrThrow({ where: { receiptKey: { startsWith: key } } });
    await db.sitePrice.upsert({ where: { printingKey: priceKey(c.printingKey, c.condition) }, create: { printingKey: priceKey(c.printingKey, c.condition), retailBits: retail, buybackBits: Math.round(retail * 0.9) }, update: { retailBits: retail } });
    return c;
  };
  /** A revealed opening for `who` holding these cards (tier, price), in this pull order. */
  const opening = async (cards: { name: string; tier: string; retail: number }[], o: { who?: string; sealed?: boolean; demo?: boolean; reversed?: boolean } = {}) => {
    const op = await db.siteOpening.create({ data: { customerId: o.who ?? me.id, packId: "prism", priceBits: 1200, sealed: !!o.sealed, demo: !!o.demo, revealedAt: o.sealed ? null : new Date(), reversedAt: o.reversed ? new Date() : null } });
    let pos = 0;
    for (const c of cards) {
      const row = await copy(c.name, c.retail);
      await db.siteCopy.update({ where: { id: row.id }, data: { status: "VAULTED", ownerId: o.who ?? me.id, openingId: op.id, pulledTier: c.tier, position: pos++ } });
    }
    return op;
  };

  it("makes one link per opening and plays the stored cards, never anything else", async () => {
    const o = await opening([{ name: "Pidgey", tier: "Common", retail: 120 }, { name: "Charizard ex", tier: "Legendary", retail: 25000 }, { name: "Eevee", tier: "Uncommon", retail: 300 }]);
    const before = await db.siteCopy.findMany({ orderBy: { id: "asc" } });
    // two taps at once still make one link
    const [a, b] = await Promise.all([replayLink(db, me, o.id, ORIGIN, "ABC2345", env), replayLink(db, me, o.id, ORIGIN, null, env)]);
    expect(a.ok && b.ok).toBe(true);
    expect(a.ok && b.ok && a.token === b.token).toBe(true);
    expect(await db.siteReplay.count()).toBe(1);
    expect(a.ok && a.link).toMatch(/^https:\/\/cardbit\.com\/r\/[A-Za-z0-9_-]{12}\?ref=ABC2345$/);
    const token = a.ok ? a.token : "";

    const v = await replayView(db, token, env);
    expect(v?.cards.map((c) => [c.name, c.tier, c.priceBits])).toEqual([["Pidgey", "Common", 120], ["Charizard ex", "Legendary", 25000], ["Eevee", "Uncommon", 300]]);
    expect(v?.best?.name).toBe("Charizard ex");
    expect(v?.by.name).toMatch(/^Collector /); // Live Pulls name (anonymous "Collector XXXX" until a username is picked)
    expect(v?.pack).toMatchObject({ id: "prism", slug: "booster", color: "#60baff" });
    // nothing about copies, owners or the opening leaks to the page
    const html = replayPage(v, { own: false, signedIn: false });
    for (const secret of [me.id, me.email, o.id, ...before.map((c) => c.id)]) expect(html).not.toContain(secret);
    expect(html).toContain("Watch the Rip");
    const data = html.slice(html.indexOf("window.cardbitReplay="), html.indexOf("</script>", html.indexOf("window.cardbitReplay=")));
    expect(data).toContain("Charizard ex");
    expect(data).not.toMatch(/25000|25,000|priceBits|buybackBits/); // other collectors never see card values
    expect(html).toContain("noindex");

    // watching (views) changes no card, balance or ledger
    await countReplayView(db, token);
    await countReplayView(db, token);
    expect((await replayView(db, token, env))?.views).toBe(2);
    expect(await db.siteCopy.findMany({ orderBy: { id: "asc" } })).toEqual(before);
    expect(await balanceOf(db, me.id)).toBe(0);
    expect(await db.siteLedger.count()).toBe(0);
  });

  it("keeps showing the pull after the card is sold back and pulled again by someone else", async () => {
    const o = await opening([{ name: "Mew ex", tier: "Epic", retail: 4000 }]);
    const r = await replayLink(db, me, o.id, ORIGIN, null, env);
    const token = r.ok ? r.token : "";
    const c = await db.siteCopy.findFirstOrThrow({ where: { openingId: o.id } });
    const other = await db.siteCustomer.create({ data: { email: "other@replay.test" } });
    const theirs = await db.siteOpening.create({ data: { customerId: other.id, packId: "prism", priceBits: 1200, revealedAt: new Date() } });
    await db.siteCopy.update({ where: { id: c.id }, data: { ownerId: other.id, openingId: theirs.id, pulledTier: "Rare" } });
    await db.sitePrice.updateMany({ data: { retailBits: 99 } });
    expect((await replayView(db, token, env))?.cards[0]).toMatchObject({ name: "Mew ex", tier: "Epic", priceBits: 4000 });
  });

  it("only the collector's own revealed, real openings; stop turns the page off", async () => {
    const other = await db.siteCustomer.create({ data: { email: "other@replay.test" } });
    const theirs = await opening([{ name: "Snorlax", tier: "Rare", retail: 900 }], { who: other.id });
    expect(await replayLink(db, me, theirs.id, ORIGIN, null, env)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await replayLink(db, me, (await opening([{ name: "A", tier: "Common", retail: 100 }], { sealed: true })).id, ORIGIN, null, env)).toMatchObject({ ok: false, reason: "sealed" });
    expect(await replayLink(db, me, (await opening([{ name: "B", tier: "Common", retail: 100 }], { demo: true })).id, ORIGIN, null, env)).toMatchObject({ ok: false, reason: "demo" });
    expect(await replayLink(db, me, (await opening([{ name: "C", tier: "Common", retail: 100 }], { reversed: true })).id, ORIGIN, null, env)).toMatchObject({ ok: false, reason: "reversed" });
    const frozen = await db.siteCustomer.update({ where: { id: me.id }, data: { frozenAt: new Date() } });
    const f = await opening([{ name: "D", tier: "Common", retail: 100 }]);
    expect(await replayLink(db, frozen, f.id, ORIGIN, null, env)).toMatchObject({ ok: false, reason: "on_hold" });
    await db.siteCustomer.update({ where: { id: me.id }, data: { frozenAt: null } });

    const o = await opening([{ name: "Pikachu", tier: "Rare", retail: 1500 }]);
    const r = await replayLink(db, me, o.id, ORIGIN, null, env);
    const token = r.ok ? r.token : "";
    expect(await replayStatus(db, me, o.id, ORIGIN, null, env)).toMatchObject({ link: `${ORIGIN}/r/${token}` });
    // someone else can't stop it
    expect(await stopReplay(db, other, { token })).toMatchObject({ stopped: false });
    expect(await replayView(db, token, env)).not.toBeNull();
    expect(await stopReplay(db, me, { token })).toMatchObject({ stopped: true });
    expect(await replayView(db, token, env)).toBeNull();
    expect(replayPage(null, null)).toContain("This Replay Isn’t Available");
    // sharing again turns the same link back on
    const again = await replayLink(db, me, o.id, ORIGIN, null, env);
    expect(again.ok && again.token).toBe(token);
    expect(await replayView(db, token, env)).not.toBeNull();
    // SITE_REPLAY=off: no links, no pages
    expect(await replayView(db, token, { SITE_REPLAY: "off" })).toBeNull();
    expect(await replayLink(db, me, o.id, ORIGIN, null, { SITE_REPLAY: "off" })).toMatchObject({ ok: false, reason: "off" });
    // Shared Hit links reuse the opening's replay
    expect(await replayTokenForOpening(db, o.id, env)).toBe(token);
  });

  it("a private profile shows as A Cardbit Collector with no profile link", async () => {
    await db.siteCustomer.update({ where: { id: me.id }, data: { profilePublic: false } });
    const o = await opening([{ name: "Gengar", tier: "Epic", retail: 3000 }]);
    const r = await replayLink(db, me, o.id, ORIGIN, null, env);
    const v = await replayView(db, r.ok ? r.token : "", env);
    expect(v?.by).toEqual({ name: "A Cardbit Collector", profile: null });
  });
});
