// Past Winners in the Daily Giveaway window (Jan 1 2027): who is named, and who can be offered a trade.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { binderAction } from "../engage/social/binders.server";
import { answerRequest, block, sendRequest } from "../engage/social/friends.server";
import { tradeBuilder } from "../engage/social/trades.server";
import { setUsername } from "../engage/social/usernames.server";
import { SITE_SHOP } from "../rewards/rewards.server";
import { pastWinners, pastWinnersOn } from "./giveaway-winners.server";
import { withPastWinnersCopy } from "./past-winners-copy";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const on = { CARDBIT_SITE: "on", SITE_CHAT: "on", SITE_CHAT_AI: "off" } as unknown as NodeJS.ProcessEnv;

describe("Past Winners switch", () => {
  const staff = { email: "trevor@poke-collect.com" }, fan = { email: "fan@gmail.com" };
  it("is staff only until it is turned on", () => {
    expect([pastWinnersOn(staff, on), pastWinnersOn(fan, on), pastWinnersOn(null, on)]).toEqual([true, false, false]);
    const all = { ...on, SITE_GIVEAWAY_WINNERS: "on" };
    expect([pastWinnersOn(fan, all), pastWinnersOn(null, all)]).toEqual([true, true]);
    expect(pastWinnersOn(staff, { ...on, SITE_GIVEAWAY_WINNERS: "off" })).toBe(false);
  });
  it("keeps the page copy in step", () => {
    const html = "a<!--winners:start-->new<!--winners:end--><!--winnersoff:start-->old<!--winnersoff:end-->";
    expect([withPastWinnersCopy(html, true), withPastWinnersCopy(html, false)]).toEqual(["anew", "aold"]);
  });
});

describe.skipIf(!url)("Past Winners", () => {
  type V = { id: string; email: string; frozenAt: null };
  const make = async (key: string, opts: { name?: boolean; paid?: boolean; isPublic?: boolean } = {}): Promise<V> => {
    const email = key + "@winners.test";
    const c = await db.siteCustomer.create({ data: { email, name: "Real Name", profilePublic: opts.isPublic ?? true } });
    await confirmAge(db, SITE_SHOP, c.id, "prompt");
    if (opts.name !== false) await setUsername(db, c.id, "Win" + key, async () => ({ allow: true, reason: "" }), on);
    if (opts.paid !== false) await db.siteTopup.create({ data: TOPUP(c.id) });
    return { id: c.id, email, frozenAt: null };
  };
  const TOPUP = (customerId: string) => ({ customerId, status: "CREDITED" as const, baseBits: 1000, bonusBits: 0, cents: 1000, billingState: "AL", billingZip: "35758" });
  const win = (day: string, winnerId: string, prizeCopyId?: string) =>
    db.cardbitGiveawayRound.create({ data: { shop: SITE_SHOP, day, opensAt: new Date(), closesAt: new Date(), closedAt: new Date(), seed: "s" + day, commitment: "c", winnerId, prizeKind: "card", prizeTitle: "Umbreon", prizeCopyId } });
  const card = async (owner: string) => {
    const id = "win-" + owner;
    await db.siteCopy.create({ data: { id, receiptKey: id, printingKey: id, title: "Umbreon", game: "pokemon", setName: "Winners Set", number: "1", name: "Umbreon", finish: "Holofoil", language: "English", condition: "NM", lookKey: id, faceKey: id, status: "VAULTED", ownerId: owner } });
    const t = (await binderAction(db, owner, { action: "create", title: "Trade Pile", forTrade: true, public: true })) as { created: string };
    await binderAction(db, owner, { action: "add", id: t.created, copyIds: [id] });
    return id;
  };
  let trader: V, hidden: V, empty: V, unnamed: V, me: V, unpaid: V;
  const row = async (viewer: string | null, day: string) => (await pastWinners(db, viewer)).find((r) => r.day === day)!;

  beforeAll(async () => {
    Object.assign(process.env, on);
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    trader = await make("Trader"); hidden = await make("Hidden", { isPublic: false }); empty = await make("Empty");
    unnamed = await make("Unnamed", { name: false }); me = await make("Me"); unpaid = await make("Unpaid", { paid: false });
    await win("2026-12-20", trader.id, await card(trader.id));
    await win("2026-12-21", hidden.id, await card(hidden.id));
    await win("2026-12-22", empty.id); await win("2026-12-23", unnamed.id); await win("2026-12-24", me.id);
  }, 120_000);
  afterAll(() => db.$disconnect());

  it("offers a trade only where the trade builder would open with cards", async () => {
    const r = await row(me.id, "2026-12-20");
    expect(r.winner).toMatchObject({ name: "WinTrader", upForTrade: 1, prizeUp: true });
    const { profileSlug } = await db.siteCustomer.findUniqueOrThrow({ where: { id: trader.id } });
    expect(r.winner!.tradeWith).toBe("p:" + profileSlug);
    await expect(tradeBuilder(db, me, r.winner!.tradeWith, on)).resolves.toBeTruthy();
    expect((await row(me.id, "2026-12-22")).winner).toMatchObject({ name: "WinEmpty", tradeWith: null, upForTrade: 0 });
    expect((await row(unpaid.id, "2026-12-20")).winner!.tradeWith).toBeNull();
    expect((await row(null, "2026-12-20")).winner).toMatchObject({ tradeWith: null, profile: "/collector/" + profileSlug });
  });

  it("marks the viewer's own win", async () => {
    expect(await row(me.id, "2026-12-24")).toMatchObject({ yours: true, winner: { tradeWith: null } });
  });

  it("never names a private profile, an email, a real name or an account id", async () => {
    expect((await row(me.id, "2026-12-21")).winner).toBeNull();
    expect((await row(me.id, "2026-12-23")).winner!.name).toMatch(/^Collector [0-9A-F]{4}$/);
    const text = JSON.stringify(await pastWinners(db, me.id));
    for (const secret of ["Real Name", "@winners.test", trader.id, hidden.id, "WinHidden"]) expect(text).not.toContain(secret);
  });

  it("shows a private profile to friends, without counting their cards", async () => {
    const r = await sendRequest(db, me, { username: "WinHidden" }, on);
    await answerRequest(db, hidden, r.id, "accept", on);
    expect((await row(me.id, "2026-12-21")).winner).toMatchObject({ name: "WinHidden", tradeWith: r.id, upForTrade: 0, prizeUp: false });
    expect((await row(unpaid.id, "2026-12-21")).winner).toBeNull();
  });

  it("hides a winner who blocked the viewer, and a closed account", async () => {
    await block(db, trader, { username: "WinMe" });
    expect((await row(me.id, "2026-12-20")).winner).toBeNull();
    await db.siteCustomer.update({ where: { id: empty.id }, data: { closedAt: new Date() } });
    expect((await row(null, "2026-12-22")).winner).toBeNull();
  });
});
