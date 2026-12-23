import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drawWinners, snapshotHash, type Ticket } from "../../giveaway/draw";
import { sha } from "../../giveaway/entries.server";
import { selfExclude } from "../play/limits.server";
import { logMailIn } from "./mail-in.server";
import { siteFacts } from "../help/facts.server";
import { knowledge } from "../help/knowledge.server";
import { MEW_PREVIEWS, mewHtml, previewMew, type MewPreview } from "./mew-page";
import { MEW_ARV_BITS, MEW_CLOSES_UTC, MEW_DAILY, MEW_DAY, MEW_DRAW_UTC, MEW_MAIL_IN, MEW_OPENS_UTC, MEW_PER_100, mewBoost, mewLive, mewMode, mewPhase, mewPreviewCookie, mewPublic, withMewCopy } from "./mew-mode";
import { MEW_EVENT, MEW_SHOP, awardMew, claimMew, holdMewEntrant, mewFundEntries, mewMine, mewStats, mewView, nextMewWinner, settleMew, voidMewFundEntries } from "./mew.server";
import { MEW_PRIZE_COPY } from "./prize-hold.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ON = { SITE_MEW: "on" } as NodeJS.ProcessEnv;
/** Noon CT on a day. */
const noon = (day: string) => new Date(day + "T18:00:00Z");
const DAY = noon("2026-12-28");

describe("Mew Giveaway switch, dates and copy", () => {
  it("is staff-only until SITE_MEW=on, then runs Dec 26 to Jan 28 Central with the draw Jan 29 at 8 PM", () => {
    expect([{}, { SITE_MEW: "x" }, { SITE_MEW: "OFF" }, ON].map((e) => mewMode(e as NodeJS.ProcessEnv))).toEqual(["staff", "staff", "off", "on"]);
    const ct = (t: number) => new Date(t).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    expect([MEW_OPENS_UTC, MEW_CLOSES_UTC - 60_000, MEW_DRAW_UTC].map(ct)).toEqual(["Sat, Dec 26, 12:00 AM", "Thu, Jan 28, 11:59 PM", "Fri, Jan 29, 8:00 PM"]);
    expect([MEW_OPENS_UTC - 1, MEW_OPENS_UTC, MEW_CLOSES_UTC - 1, MEW_CLOSES_UTC, MEW_DRAW_UTC].map((t) => mewLive(t, ON))).toEqual([false, true, true, false, false]);
    expect([MEW_OPENS_UTC - 1, MEW_OPENS_UTC, MEW_CLOSES_UTC, MEW_DRAW_UTC].map(mewPhase)).toEqual(["soon", "open", "closed", "draw"]);
    expect(mewLive(DAY.getTime(), {} as NodeJS.ProcessEnv)).toBe(false);
    expect([mewPublic(MEW_OPENS_UTC - 1, ON), mewPublic(MEW_DRAW_UTC, ON), mewPublic(MEW_DRAW_UTC, {} as NodeJS.ProcessEnv)]).toEqual([false, true, false]);
    expect(["2026-12-26", "2026-12-27", "2027-01-15", "2027-01-28"].map(mewBoost)).toEqual([2, 1, 2, 2]);
    expect(["cb_mew=1", "a=1; cb_mew=1; b", "cb_mew=11", "xcb_mew=1", "", null].map(mewPreviewCookie)).toEqual([true, true, false, false, false, false]);
  });
  it("swaps the gated copy blocks", () => {
    const html = "a<!--mew:start-->NEW<!--mew:end-->b<!--mewoff:start-->OLD<!--mewoff:end-->c";
    expect([withMewCopy(html, false), withMewCopy(html, true)]).toEqual(["abOLDc", "aNEWbc"]);
  });
});

describe("Mew Giveaway pages", () => {
  const read = (f: string) => readFileSync(new URL(`../partials/${f}.html`, import.meta.url), "utf8");
  it("keeps every mention off customer pages and Ask Latch until it's on, then states the same dates and rates", () => {
    for (const f of ["how-it-works", "policies", "official-rules"]) {
      expect(withMewCopy(read(f), false)).not.toMatch(/mew giveaway|G\/RGB|mew:/i);
      expect(withMewCopy(read(f), true)).toMatch(/Mew Giveaway/);
      expect(withMewCopy(read(f), true)).not.toMatch(/<!--mew/);
    }
    const old = withMewCopy(read("official-rules"), false), rules = withMewCopy(read("official-rules"), true);
    expect(old).toContain("WILL NOT INCREASE YOUR CHANCES");
    expect(old).toContain("(December 2026) and the <strong>Christmas Eve Mega Giveaway</strong> (December 2026) (each a \"Promotion\")");
    expect(rules).not.toContain("WILL NOT INCREASE");
    expect(rules).toContain(`<strong>${MEW_DAILY} entries</strong>`);
    expect(rules).toContain(`<strong>${MEW_PER_100} entries for every 100 purchased Cardbits</strong>`);
    expect(rules).toContain(`worth <strong>${MEW_MAIL_IN} entries</strong>`);
    expect(rules).toContain(`$${(MEW_ARV_BITS / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    expect(siteFacts(true)).not.toMatch(/Mew Giveaway/);
    vi.stubEnv("SITE_MEW", "on");
    vi.useFakeTimers({ toFake: ["Date"], now: MEW_OPENS_UTC - 1 });
    expect([siteFacts(true), knowledge()].join()).not.toMatch(/Mew Giveaway/); // switched on early still shows nothing
    vi.setSystemTime(MEW_OPENS_UTC);
    expect(siteFacts(true)).toMatch(/Green RGB Mew Giveaway, Dec 26 2026/);
    expect(knowledge()).toMatch(/Mew Giveaway[\s\S]*Mew Giveaway/);
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("draws every staff preview state with the right action and never a way to enter once closed", () => {
    const draw = (v: MewPreview) => mewHtml({ ...previewMew(v), path: "/mew", card: "c.jpg", bits: "b.png" });
    expect(draw("enter")).toContain('name="state"');
    expect(draw("open")).toContain(`Claim ${MEW_DAILY} Free Entries`);
    expect(draw("claimed")).toContain("Free Entries Claimed");
    expect(draw("double")).toMatch(/Double Entry Day<\/span>[\s\S]*<s>\+10<\/s>\+20 /);
    expect(draw("guest")).toContain("Sign In to Enter Free");
    for (const v of ["closed", "won", "drawn", "guest", "claimed"] as const) expect(draw(v)).not.toContain("<form");
    expect(draw("won")).toContain("You Were <em>Drawn!</em>");
    expect(draw("drawn")).not.toContain("You Were");
    for (const v of Object.keys(MEW_PREVIEWS) as MewPreview[]) expect(draw(v)).not.toMatch(/undefined|NaN|—/);
  });
});

describe.skipIf(!url)("Mew Giveaway entries, drawing and award", () => {
  let a = "", b = "", c = "";
  const mail = "@mew.test", ids = () => [a, b, c];
  const cust = (id: string) => db.siteCustomer.findUniqueOrThrow({ where: { id } });
  const claim = async (id: string, now = DAY, ip = "9.9.9.9", input: Record<string, unknown> = { region: "TX", adult: "on" }) => claimMew(db, await cust(id), input, { now, ip });
  const fund = (id: string, key: string, bits: number, now = DAY) => db.$transaction((tx) => mewFundEntries(tx, id, key, bits, now));
  const entries = async (id: string, now = DAY) => (await mewMine(db, id, now)).entries;
  let n = 0;
  const postcard = (email: string, receivedOn: string, extra: Record<string, unknown> = {}) => ({ ref: `MI-20270101-${String(++n).padStart(3, "0")}`, promo: "mew", account: email, region: "TX", adult: true, receivedOn, ...extra });
  const wipe = async () => {
    const people = (await db.siteCustomer.findMany({ where: { email: { endsWith: mail } }, select: { id: true } })).map((x) => x.id);
    await db.siteAdventClaim.deleteMany({ where: { event: MEW_EVENT } });
    await db.cardbitMailIn.deleteMany({ where: { promo: "mew" } });
    for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit] as unknown as { deleteMany: (x: unknown) => Promise<unknown> }[]) await t.deleteMany({ where: { shop: MEW_SHOP } });
    await db.cardbitGiveawayPerson.deleteMany({ where: { customerId: { in: people } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: people } } });
    await db.siteCopyEvent.deleteMany({ where: { copyId: MEW_PRIZE_COPY } });
    await db.siteCopy.deleteMany({ where: { id: MEW_PRIZE_COPY } });
    await db.siteCustomer.deleteMany({ where: { id: { in: people } } });
  };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    vi.stubEnv("SITE_MEW", "on");
    vi.stubEnv("CARDBIT_SITE", "on");
    await wipe();
    [a, b, c] = await Promise.all(["a", "b", "c"].map(async (x) => (await db.siteCustomer.create({ data: { email: x + mail } })).id));
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await wipe();
    await db.$disconnect();
  });

  it("gives 50 free entries once a day after state and age, even with simultaneous taps", async () => {
    await expect(claim(a, DAY, "1.1.1.1", {})).rejects.toThrow(/state where you live/);
    await expect(claim(a, DAY, "1.1.1.1", { region: "TX" })).rejects.toThrow(/18 or older/);
    await expect(claim(a, DAY, "1.1.1.1", { region: "PR", adult: "on" })).rejects.toThrow(/state where you live/);
    const r = await Promise.all([claim(a), claim(a), claim(a)]);
    expect(r.filter((x) => !x.replay)).toHaveLength(1);
    expect(await entries(a)).toBe(50);
    // The next day needs no details again; a Double Entry Day doesn't change the free entries.
    await claimMew(db, await cust(a), {}, { now: noon("2027-01-15") });
    expect(await entries(a)).toBe(100);
    const v = await mewView(db, a, noon("2027-01-15"));
    expect(v).toMatchObject({ phase: "open", boost: 2, entries: 100, claimed: true, needsDetails: false, drawn: false, seed: null, won: null });
    expect((await mewView(db, a, noon("2027-01-16"))).claimed).toBe(false);
  });

  it("reuses the state and age from the Daily or Mega Giveaway, including a staff hold", async () => {
    await db.cardbitGiveawayPerson.createMany({ data: [{ shop: "cardbit-site", customerId: a, region: "AL", ageConfirmedAt: DAY }, { shop: "cardbit-site-mega", customerId: b, region: "GA", ageConfirmedAt: DAY, held: true }] });
    expect((await mewView(db, a, DAY)).needsDetails).toBe(false);
    expect((await claimMew(db, await cust(a), {}, { now: DAY })).entries).toBe(50);
    await expect(claimMew(db, await cust(b), {}, { now: DAY })).rejects.toThrow(/under review/);
  });

  it("only takes entries while it's on and open, from accounts in good standing, three per connection a day", async () => {
    await expect(claim(a, new Date(MEW_OPENS_UTC - 1))).rejects.toThrow(/isn't open yet/);
    await expect(claim(a, new Date(MEW_CLOSES_UTC))).rejects.toThrow(/closed/);
    await db.siteCustomer.update({ where: { id: a }, data: { frozenAt: DAY } });
    await expect(claim(a)).rejects.toThrow(/can't enter/);
    await selfExclude(db, b, 6, DAY);
    await expect(claim(b)).rejects.toThrow(/self-exclusion is active/);
    vi.stubEnv("SITE_MEW", "staff");
    await expect(claim(c)).rejects.toThrow(/closed/);
    await fund(c, "t0", 5000);
    expect(await db.cardbitGiveawayEvent.count({ where: { shop: MEW_SHOP } })).toBe(0);
    vi.stubEnv("SITE_MEW", "on");
    const more = await Promise.all([1, 2, 3, 4].map((i) => db.siteCustomer.create({ data: { email: `ip${i}${mail}` } })));
    for (const m of more.slice(0, 3)) await claim(m.id, DAY, "5.5.5.5");
    await expect(claim(more[3].id, DAY, "5.5.5.5")).rejects.toThrow(/Internet Connection/);
    await claim(more[3].id, noon("2026-12-29"), "5.5.5.5");
  });

  it("adds 10 entries per purchased $1, twice that on a Double Entry Day, once per payment, and takes them back", async () => {
    await fund(a, "t1", 1000);
    await fund(a, "t1", 1000);
    await fund(a, "t2", 50000, noon("2027-01-28"));
    await fund(a, "t3", 99);
    await fund(a, "t4", 1000, new Date(MEW_CLOSES_UTC));
    expect(await entries(a)).toBe(100 + 10_000);
    await db.$transaction((tx) => voidMewFundEntries(tx, "t2"));
    await db.$transaction((tx) => voidMewFundEntries(tx, "none"));
    expect(await entries(a)).toBe(100);
  });

  it("counts one postcard per person per day received, the same as a $10 purchase", async () => {
    const now = noon("2027-01-29"); // logged after entries close, before the drawing
    expect(await logMailIn(db, "staff", postcard("a" + mail, "2027-01-04"), now)).toMatchObject({ status: "accepted", value: 100, period: MEW_DAY });
    expect((await logMailIn(db, "staff", postcard("a" + mail, "2027-01-04"), now)).reason).toBe("Over the limit for this period");
    expect(await logMailIn(db, "staff", postcard("a" + mail, "2027-01-15"), now)).toMatchObject({ status: "accepted", value: 200 });
    for (const d of ["2026-12-25", "2027-01-29"]) expect((await logMailIn(db, "staff", postcard("a" + mail, d), now)).reason).toBe("Received after the promotion ended");
    expect(await entries(a, now)).toBe(300);
    vi.stubEnv("SITE_MEW", "staff");
    await expect(logMailIn(db, "staff", postcard("b" + mail, "2027-01-04"), now)).rejects.toThrow(/isn't open/);
  });

  it("draws once at 8 PM from the sealed seed, skips held, frozen and staff accounts, and can be checked by anyone", async () => {
    const staff = await db.siteCustomer.upsert({ where: { email: "mew-staff@poke-collect.com" }, update: {}, create: { email: "mew-staff@poke-collect.com" } });
    for (const id of [...ids(), staff.id]) await claim(id, DAY, "1.1.1." + id.slice(-2).charCodeAt(0));
    await fund(staff.id, "s1", 500_000);
    await fund(b, "b1", 500_000);
    await holdMewEntrant(db, "staff", "B" + mail, true);
    await fund(c, "c1", 1000);
    const sealed = (await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop: MEW_SHOP, day: MEW_DAY } } }));
    expect((await mewView(db, a, DAY)).commitment).toBe(sealed.commitment);
    expect(await settleMew(db, () => new Date(MEW_DRAW_UTC - 1))).toBe(false);
    const ran = await Promise.all([settleMew(db, () => new Date(MEW_DRAW_UTC)), settleMew(db, () => new Date(MEW_DRAW_UTC))]);
    expect(ran.filter(Boolean)).toHaveLength(1);
    const r = await db.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop: MEW_SHOP, day: MEW_DAY } } });
    const tickets = r.snapshot as unknown as Ticket[], picks = r.winnerIds as unknown as { customerId: string; code: string }[];
    expect([r.participantCount, r.totalEntries, sha(r.seed)]).toEqual([2, 200, sealed.commitment]);
    expect(snapshotHash(tickets)).toBe(r.snapshotHash);
    expect(picks.map((p) => p.code)).toEqual(drawWinners(tickets, 6, r.seed));
    expect(picks.map((p) => p.customerId).sort()).toEqual([a, c].sort());
    expect(await db.siteNotice.count({ where: { customerId: { in: [a, b, c, staff.id] }, kind: "giveaway" } })).toBe(1);
    expect((await mewView(db, picks[0].customerId, new Date(MEW_DRAW_UTC))).won).toBe("pending");
    expect((await mewView(db, picks[1].customerId, new Date(MEW_DRAW_UTC))).won).toBeNull();
    await db.cardbitGiveawayPerson.deleteMany({ where: { customerId: staff.id, shop: MEW_SHOP } });
  });

  it("gives the held card only to the confirmed person in line, once, or moves on to a backup", async () => {
    for (const id of ids()) await claim(id, DAY, "2.2.2." + id.slice(-1).charCodeAt(0));
    await expect(awardMew(db, "staff", a)).rejects.toThrow(/hasn't run/);
    await settleMew(db, () => new Date(MEW_DRAW_UTC));
    const [first, second, third] = (await mewStats(db)).picks.map((p) => p.customerId);
    await expect(awardMew(db, "staff", second)).rejects.toThrow(/isn't the one in line/);
    await expect(awardMew(db, "staff", first)).rejects.toThrow(/isn't on cardbit/);
    await db.siteCopy.create({ data: { id: MEW_PRIZE_COPY, receiptKey: "mew-t", printingKey: "mew-pk", title: "Mew", game: "pokemon", setName: "Set", number: "G/RGB", name: "Mew", finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: "ml", faceKey: "mf", status: "DRAFT" } });
    await expect(awardMew(db, "staff", first)).rejects.toThrow(/isn't being held/);
    await db.siteCopy.update({ where: { id: MEW_PRIZE_COPY }, data: { status: "PRIZE" } });
    await expect(nextMewWinner(db, "staff", first, "")).rejects.toThrow(/reason/);
    expect(await nextMewWinner(db, "staff", first, "No reply by Feb 5")).toEqual({ passed: first, next: second });
    await expect(nextMewWinner(db, "staff", first, "again")).rejects.toThrow(/isn't the one in line/);
    expect(await awardMew(db, "staff", second)).toEqual({ customerId: second, place: 2 });
    expect(await db.siteCopy.findUnique({ where: { id: MEW_PRIZE_COPY } })).toMatchObject({ status: "VAULTED", ownerId: second, acquiredVia: "giveaway" });
    for (const id of [second, third]) await expect(awardMew(db, "staff", id)).rejects.toThrow(/already been awarded/);
    expect((await mewView(db, second, new Date(MEW_DRAW_UTC))).won).toBe("awarded");
    expect((await mewView(db, first, new Date(MEW_DRAW_UTC))).won).toBeNull();
    expect(await mewStats(db)).toMatchObject({ inLine: null, card: { status: "VAULTED" } });
  });
});
