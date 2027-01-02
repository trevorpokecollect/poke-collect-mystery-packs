import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drawWinners, snapshotHash, type Ticket } from "../../giveaway/draw";
import { sha } from "../../giveaway/entries.server";
import { cardbitDay } from "../../lib/cardbit-levels";
import { selfExclude } from "../play/limits.server";
import { logMailIn } from "./mail-in.server";
import { outboundTarget } from "../analytics/track.server";
import { siteFacts } from "../help/facts.server";
import { knowledge } from "../help/knowledge.server";
import { MEW_PREVIEWS, mewHtml, previewMew, type MewPreview } from "./mew-page";
import { MEW_ARV_BITS, MEW_CLOSES_UTC, MEW_DAILY, MEW_DAY, MEW_DRAW_UTC, MEW_FRIEND, MEW_FRIEND_MAX, MEW_MAIL_IN, MEW_ONCE, MEW_OPENS_UTC, MEW_PER_100, MEW_WEEK_BONUS, MEW_WHATNOT, MEW_WHATNOT_PLACE, mewBoost, mewBoostEnds, mewLive, mewMailBoost, mewMode, mewPhase, mewPreviewCookie, mewPublic, mewPushMode, mewWhatnotOn, withMewCopy } from "./mew-mode";
import { MEW_EVENT, MEW_SHOP, awardMew, claimMew, claimMewOnce, claimMewWhatnot, ensureMewNotice, holdMewEntrant, mewBar, mewDoubleCatchUp, mewFriendEntries, mewFundEntries, mewMine, mewStats, mewTopupEntries, mewView, mewWhatnot, nextMewWinner, settleMew, voidMewFundEntries } from "./mew.server";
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
  it("says when a Double Entry Day ends, and keeps the bigger buying message to staff until SITE_MEW_PUSH=on", () => {
    expect(["2026-12-26", "2026-12-27", "2027-01-28"].map(mewBoostEnds)).toEqual(["2026-12-27T06:00:00.000Z", null, new Date(MEW_CLOSES_UTC).toISOString()]);
    expect([{}, { SITE_MEW_PUSH: "on" }, { SITE_MEW_PUSH: "off" }, ON].map((e) => mewPushMode(e as NodeJS.ProcessEnv))).toEqual(["staff", "on", "off", "staff"]);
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
    expect(rules).toContain(`adds <strong>${MEW_WEEK_BONUS} more entries</strong>`);
    expect(rules).toContain(`<strong>${MEW_FRIEND} entries</strong> when a new customer`);
    expect(rules).toContain(`Limit ${MEW_FRIEND_MAX} friends`);
    expect(rules).toContain(`<strong>${MEW_ONCE} entries</strong> once if your mobile number`);
    expect(rules).toContain(`$${(MEW_ARV_BITS / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    expect(siteFacts(true)).not.toMatch(/Mew Giveaway/);
    vi.stubEnv("SITE_MEW", "on");
    vi.useFakeTimers({ toFake: ["Date"], now: MEW_OPENS_UTC - 1 });
    expect([siteFacts(true), knowledge()].join()).not.toMatch(/Mew Giveaway/); // switched on early still shows nothing
    vi.setSystemTime(MEW_OPENS_UTC);
    expect(siteFacts(true)).toMatch(/RGB Mew Giveaway \(the green Mew card\), Dec 26 2026/);
    expect(siteFacts(true)).not.toMatch(/Double Entry|Jan 15|real Mew/i);
    expect(knowledge()).toMatch(/Mew Giveaway[\s\S]*Mew Giveaway/);
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it('calls the prize an RGB Mew, never a "Green Mew" (Trevor, Dec 26 2026)', () => {
    const bar = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    expect(bar).toContain("<strong>Win an RGB Mew</strong>");
    const pages = (Object.keys(MEW_PREVIEWS) as MewPreview[]).map((v) => mewHtml({ ...previewMew(v), path: "/mew", card: "c.jpg", bits: "b.png" }));
    expect(pages.join()).toContain("Win an <em>RGB Mew</em>");
    for (const html of [...pages, ...["how-it-works", "official-rules", "policies"].map(read)]) expect(html).not.toMatch(/Green (?:<[^>]+>)?(?:RGB|Mew)/);
  });
  it("mentions postcards and Double Entry Day dates only in the Official Rules (Trevor, Dec 23 2026)", () => {
    const hiw = withMewCopy(read("how-it-works"), true), part = hiw.slice(hiw.indexOf('id="hiw-mew"')).split("<h3")[0];
    const pages = [part, ...(Object.keys(MEW_PREVIEWS) as MewPreview[]).map((v) => mewHtml({ ...previewMew(v), path: "/mew", card: "c.jpg", bits: "b.png" }))];
    for (const html of pages) expect(html).not.toMatch(/postcard|by mail|mail-in|double entry day|jan(uary|\.)? 15/i);
    // Trevor, Dec 23 2026: never call the prize "real"; it only makes people wonder.
    for (const html of pages) expect(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "")).not.toMatch(/\breal\b/i);
    // Trevor, Dec 23 2026: Cardbits are never drawn as coins; the Buy tile shows a stack of the Cardbit icon.
    for (const html of pages) expect(html).not.toMatch(/topup-coins/);
    expect(withMewCopy(read("official-rules"), true)).toMatch(/Double Entry Days:<\/strong> on <strong>December 26, 2026, January 15, 2027 and January 28, 2027/);
  });
  it("keeps the Whatnot step's copy off every page and Ask Latch until its own switch is on, then states one amount", () => {
    const at = DAY.getTime(), e = (v?: string, mew = "on") => ({ SITE_MEW: mew, SITE_MEW_WHATNOT: v }) as unknown as NodeJS.ProcessEnv;
    expect([e(), e("staff"), e("off"), e("on"), e("on", "staff")].map((x) => mewWhatnotOn(at, x))).toEqual([false, false, false, true, false]);
    expect(mewWhatnotOn(MEW_OPENS_UTC - 1, e("on"))).toBe(false);
    const amount = `<strong>${MEW_WHATNOT.toLocaleString("en-US")} entries</strong>`;
    for (const f of ["how-it-works", "policies", "official-rules"]) {
      const before = withMewCopy(read(f), true, false), after = withMewCopy(read(f), true, true);
      expect(before).not.toMatch(/optional Whatnot|mewwn/);
      expect(withMewCopy(read(f), false, true)).not.toMatch(/optional Whatnot|mewwn/);
      expect(after).toMatch(/optional Whatnot/);
      expect(after).not.toMatch(/<!--mew/);
    }
    const rules = withMewCopy(read("official-rules"), true, true).split('id="mew"')[1];
    expect(rules).toContain(`<strong>Whatnot (optional):</strong> ${amount} once`);
    expect(rules).toMatch(new RegExp(`first valid Mew Giveaway postcard[^.]*also adds the same ${amount}, once per person, and you don't need a Whatnot account`));
    expect(rules).toMatch(/Change effective [A-Z][a-z]+ \d+, 202\d:<\/strong> Sponsor added the optional Whatnot entries/);
    expect(withMewCopy(read("how-it-works"), true, true)).toContain(`optional Whatnot sign-up adds ${amount} once`);
    vi.stubEnv("SITE_MEW", "on");
    vi.useFakeTimers({ toFake: ["Date"], now: DAY });
    expect([siteFacts(true), knowledge()].join()).not.toMatch(/optional Whatnot/i);
    vi.stubEnv("SITE_MEW_WHATNOT", "on");
    expect(siteFacts(true)).toMatch(/Optional Whatnot step on that page[^\n]*1,000 entries once/);
    expect(siteFacts(true).split("Optional Whatnot step")[1].split("\n")[0]).not.toMatch(/postcard|mail/i);
    expect(knowledge()).toMatch(/Whatnot \(optional\): 1,000 entries/);
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("shows the invite first and the username box only after the tap, with the plain invite link", () => {
    const draw = (v: MewPreview, extra: Partial<Parameters<typeof mewHtml>[0]> = {}) => mewHtml({ ...previewMew(v), path: "/mew", card: "c.jpg", bits: "b.png", ...extra }).split('id="mw-whatnot"')[1]?.split("</li>")[0] ?? "";
    const link = draw("whatnot").match(/<a class="mw-wnb"[^>]*>/)![0];
    expect(link).toContain('href="https://whatnot.com/invite/pokecollectcards"');
    expect(outboundTarget("https://whatnot.com/invite/pokecollectcards", "/mew", link.match(/data-place="([^"]+)"/)![1])).toEqual({ dest: "whatnot-invite", place: MEW_WHATNOT_PLACE });
    expect(draw("whatnot")).toMatch(/^>/); // closed: no data-open
    expect(draw("whatnot")).toContain("Join Whatnot, Get $25");
    expect(draw("whatnot-back")).toMatch(/^ data-open>[\s\S]*Claim 1,000 Entries[\s\S]*Open Whatnot Again/);
    expect(draw("whatnot-ready")).toMatch(/Claim 1,000 Entries[\s\S]*@yourname/);
    expect(draw("whatnot-ready")).not.toContain("<input id");
    expect(draw("whatnot-done")).toContain("✓ Entries Added");
    expect(draw("enter")).toContain("Enter Free First");
    expect(draw("guest")).toMatch(/sign-in[\s\S]*Sign In/);
    expect(draw("whatnot", { whatnot: { state: "ready", name: "old", typed: '"><b>', error: "Taken <x>" } })).toMatch(/^ data-open>[\s\S]*Taken &lt;x&gt;[\s\S]*value="&quot;&gt;&lt;b&gt;"/);
    expect(draw("whatnot", { whatnot: null })).toBe("");
    for (const v of ["closed", "won", "drawn"] as const) expect(draw(v)).toBe("");
  });
  it("draws every staff preview state with the right action and never a way to enter once closed", () => {
    const draw = (v: MewPreview) => mewHtml({ ...previewMew(v), path: "/mew", card: "c.jpg", bits: "b.png" });
    expect(draw("enter")).toContain('name="state"');
    expect(draw("open")).toContain(`Claim ${MEW_DAILY} Free Entries`);
    expect(draw("claimed")).toContain("✓ Claimed Today");
    expect(draw("double")).toMatch(/Double Entries Today<\/span>[\s\S]*<s>\+10<\/s>\+20 Entries per \$1/);
    expect(draw("open")).toMatch(/data-mw-buy="10000"[^>]*>\$100<small>\+1,000</);
    expect(draw("open")).toContain('name="what" value="discord"');
    expect(draw("enter")).toContain('href="/account/discord"');
    expect(draw("guest")).toContain("Sign In to Enter Free");
    for (const v of ["closed", "won", "drawn", "guest"] as const) expect(draw(v)).not.toContain("<form");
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
  /** The "Cardbits Added" screen's number as of a moment. */
  const mewTopupEntriesOn = async (now: Date, id: string) => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    try { return await mewTopupEntries(db, id); } finally { vi.useRealTimers(); }
  };
  let n = 0;
  const postcard = (email: string, receivedOn: string, extra: Record<string, unknown> = {}) => ({ ref: `MI-20270101-${String(++n).padStart(3, "0")}`, promo: "mew", account: email, region: "TX", adult: true, receivedOn, ...extra });
  const wipe = async () => {
    const people = (await db.siteCustomer.findMany({ where: { email: { endsWith: mail } }, select: { id: true } })).map((x) => x.id);
    await db.siteAdventClaim.deleteMany({ where: { event: MEW_EVENT } });
    await db.cardbitMailIn.deleteMany({ where: { promo: "mew" } });
    for (const t of [db.cardbitGiveawayEvent, db.cardbitGiveawayRound, db.cardbitGiveawayPerson, db.cardbitGiveawayAudit] as unknown as { deleteMany: (x: unknown) => Promise<unknown> }[]) await t.deleteMany({ where: { shop: MEW_SHOP } });
    await db.cardbitGiveawayPerson.deleteMany({ where: { customerId: { in: people } } });
    await db.siteNotice.deleteMany({ where: { customerId: { in: people } } });
    await db.siteReferral.deleteMany({ where: { referrerId: { in: people } } });
    await db.siteReferralCode.deleteMany({ where: { customerId: { in: people } } });
    await db.siteMarketing.deleteMany({ where: { OR: [{ customerId: { in: people } }, { smsPhone: "+12055550147" }] } });
    await db.siteDiscordLink.deleteMany({ where: { customerId: { in: people } } });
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

  it("doubles only from 4 PM to midnight CT on Dec 29 2026, and tops up purchases an older copy credited, once", async () => {
    const at = (iso: string) => new Date(iso), from = at("2026-12-29T22:00:00Z"), to = at("2026-12-30T06:00:00Z"), before = (d: Date) => new Date(d.getTime() - 1);
    expect([before(from), from, before(to), to].map((d) => mewBoost(cardbitDay(d), d.getTime()))).toEqual([1, 2, 2, 1]);
    expect(mewBoostEnds("2026-12-29", from.getTime())).toBe(to.toISOString());
    expect(["2026-12-28", "2026-12-29", "2026-12-31", "2026-12-26"].map(mewMailBoost)).toEqual([1, 2, 1, 2]);
    await fund(a, "early", 1000, before(from));
    await fund(a, "new", 1000, from);
    expect(await entries(a)).toBe(300);
    await fund(a, "old", 1000, before(from));
    const set = (key: string, postedAt: Date) => db.cardbitGiveawayEvent.updateMany({ where: { key: "fund:" + key }, data: { postedAt } });
    await set("early", before(from)); await set("new", from); await set("old", at("2026-12-29T22:10:00Z"));
    expect(await mewDoubleCatchUp(db, before(from))).toBe(0);
    expect(await Promise.all([mewDoubleCatchUp(db, at("2026-12-29T22:30:00Z")), mewDoubleCatchUp(db, at("2026-12-29T22:30:00Z"))]).then((r) => r.sort())).toEqual([0, 1]);
    expect(await entries(a)).toBe(500);
    await db.$transaction((tx) => voidMewFundEntries(tx, "old"));
    expect(await entries(a)).toBe(300);
  });

  it("tells the bar and the Buy window what $1 adds today, with the bigger message for staff accounts only until it's on", async () => {
    const [shopper, staff] = [{ id: a, email: "a@example.test" }, { id: a, email: "test@poke-collect.com" }];
    const bar = async (who: typeof shopper | null, at = noon("2026-12-26")) => { const m = await mewBar(db, who, null, at); return m && [m.push, m.boost, "boostEndsAt" in m ? m.boostEndsAt : undefined]; };
    vi.stubEnv("SITE_MEW", "on");
    expect(await bar(null)).toEqual([false, 2, "2026-12-27T06:00:00.000Z"]);
    expect(await bar(shopper)).toEqual([false, 2, "2026-12-27T06:00:00.000Z"]);
    expect(await bar(shopper, DAY)).toEqual([false, 1, null]);
    expect((await bar(staff))?.[0]).toBe(true);
    vi.stubEnv("SITE_MEW_PUSH", "on");
    expect([(await bar(null))?.[0], (await bar(shopper))?.[0]]).toEqual([true, true]);
    vi.stubEnv("SITE_MEW_PUSH", "off");
    expect((await bar(staff))?.[0]).toBe(false);
  });
  it("adds 100 on every 7th claim, in a row or not", async () => {
    for (const d of ["2026-12-26", "2026-12-27", "2026-12-31", "2027-01-02", "2027-01-03", "2027-01-15"]) expect((await claim(a, noon(d))).entries).toBe(MEW_DAILY);
    const seventh = await Promise.all([claim(a, noon("2027-01-20")), claim(a, noon("2027-01-20"))]);
    expect(seventh.map((r) => r.replay).sort()).toEqual([false, true]);
    expect(seventh.find((r) => !r.replay)!.entries).toBe(MEW_DAILY + MEW_WEEK_BONUS);
    expect(await mewView(db, a, noon("2027-01-20"))).toMatchObject({ claims: 7, entries: 7 * MEW_DAILY + MEW_WEEK_BONUS });
    expect((await claim(a, noon("2027-01-21"))).entries).toBe(MEW_DAILY);
  });

  it("adds text alert and Discord entries once each, only when joined, and never twice for one phone or Discord account", async () => {
    const once = async (id: string, what: "texts" | "discord", now = DAY) => claimMewOnce(db, await cust(id), what, now);
    await expect(once(a, "texts")).rejects.toThrow(/free daily entries first/);
    await claim(a), await claim(b);
    await expect(once(a, "texts")).rejects.toThrow(/Join Cardbit text alerts/);
    await expect(once(a, "discord")).rejects.toThrow(/Link your Discord/);
    const phone = "+12055550147", joined = { smsPhone: phone, smsRequestedAt: DAY };
    await db.siteMarketing.create({ data: { customerId: a, ...joined } });
    await db.siteDiscordLink.create({ data: { customerId: a, discordUserId: "mew-d1" } });
    expect(await mewView(db, a, DAY)).toMatchObject({ texts: "ready", discord: "ready" });
    const r = await Promise.all([once(a, "texts"), once(a, "texts"), once(a, "discord")]);
    expect(r.filter((x) => !x.replay)).toHaveLength(2);
    expect(await mewView(db, a, DAY)).toMatchObject({ texts: "claimed", discord: "claimed", entries: MEW_DAILY + 2 * MEW_ONCE });
    // The number and the Discord account move to a second Cardbit account: nothing more.
    await db.siteMarketing.delete({ where: { customerId: a } });
    await db.siteDiscordLink.delete({ where: { customerId: a } });
    await db.siteMarketing.create({ data: { customerId: b, ...joined } });
    await db.siteDiscordLink.create({ data: { customerId: b, discordUserId: "mew-d1" } });
    await expect(once(b, "texts")).rejects.toThrow(/another Cardbit account/);
    await expect(once(b, "discord")).rejects.toThrow(/another Cardbit account/);
    expect(await entries(b)).toBe(MEW_DAILY);
    await db.siteMarketing.update({ where: { customerId: b }, data: { smsPhone: "+12055550148", smsOptOutAt: new Date(DAY.getTime() + 1) } });
    await expect(once(b, "texts")).rejects.toThrow(/Join Cardbit text alerts/);
    await expect(once(a, "texts", new Date(MEW_CLOSES_UTC))).rejects.toThrow(/closed/);
  });

  it("gives the inviter 500 entries and a bell for a friend's first top-up, up to 25 friends, and takes them back on a refund", async () => {
    const friend = (id: string, topup: string, baseBits = 2000) => db.$transaction((tx) => mewFriendEntries(tx, { id: topup, customerId: id, baseBits }, DAY));
    await friend(b, "none"); // nobody invited b
    await db.siteReferral.create({ data: { referrerId: a, refereeId: b } });
    await friend(b, "f0", 1000); // the invite bonus starts at $10, these entries at $20 (Official Rules G2)
    expect(await entries(a)).toBe(0);
    await friend(b, "f1"), await friend(b, "f1");
    await fund(b, "f1", 2000);
    expect([await entries(a), await entries(b)]).toEqual([MEW_FRIEND, 200]);
    expect(await mewTopupEntriesOn(DAY, "f1")).toBe(200);
    expect(await db.siteNotice.count({ where: { customerId: a, dedupeKey: { contains: "mew-2027-friend-f1" } } })).toBe(1);
    expect((await mewView(db, a, DAY)).friends).toBe(1);
    await db.$transaction((tx) => voidMewFundEntries(tx, "f1"));
    expect([await entries(a), await entries(b), await mewTopupEntriesOn(DAY, "f1")]).toEqual([0, 0, 0]);
    await db.cardbitGiveawayEvent.createMany({ data: Array.from({ length: MEW_FRIEND_MAX }, (_, i) => ({ shop: MEW_SHOP, day: MEW_DAY, customerId: a, key: `friend:x${i}`, kind: "friend", entries: MEW_FRIEND })) });
    await friend(b, "f2");
    expect(await entries(a)).toBe(MEW_FRIEND_MAX * MEW_FRIEND);
  });

  describe("the optional Whatnot step", () => {
    const wn = async (id: string, name?: unknown, now = DAY) => claimMewWhatnot(db, await cust(id), name, now);
    const state = async (id: string, now = DAY) => mewWhatnot(db, await cust(id), undefined, now);
    const tap = (id: string, createdAt = DAY) => db.siteOutboundClick.create({ data: { visitorId: "mewwnvisitor00001", customerId: id, dest: "whatnot-invite", place: MEW_WHATNOT_PLACE, createdAt } });
    beforeEach(async () => {
      vi.stubEnv("SITE_MEW_WHATNOT", "on");
      await db.siteOutboundClick.deleteMany({ where: { visitorId: "mewwnvisitor00001" } });
      await db.siteWhatnotClaim.deleteMany({ where: { username: { startsWith: "MewWn" } } });
      await db.cardbitGiveawayPerson.deleteMany({ where: { whatnotUsernameKey: { startsWith: "mewwn" } } });
    });
    afterAll(async () => { await db.siteOutboundClick.deleteMany({ where: { visitorId: "mewwnvisitor00001" } }); });

    it("adds 1,000 entries once per person and per Whatnot username, after the tap and the name", async () => {
      expect(await mewWhatnot(db, null, undefined, DAY)).toEqual({ state: "join", name: null });
      await expect(wn(a, "MewWn1")).rejects.toThrow(/free daily entries first/);
      await claim(a), await claim(b);
      expect(await state(a)).toEqual({ state: "join", name: null });
      await tap(a);
      expect(await state(a)).toEqual({ state: "name", name: null });
      for (const bad of ["", "  ", "a", "pokecollectcards", "has spaces and !"]) await expect(wn(a, bad)).rejects.toThrow(/Type your Whatnot username/);
      const both = await Promise.all([wn(a, "@MewWn1"), wn(a, "MewWn1")]);
      expect(both.map((r) => r.replay).sort()).toEqual([false, true]);
      expect(await state(a)).toEqual({ state: "claimed", name: "MewWn1" });
      expect(await wn(a, "MewWn2")).toMatchObject({ replay: true });
      expect(await entries(a)).toBe(MEW_DAILY + MEW_WHATNOT);
      await expect(wn(b, "https://whatnot.com/user/mewwn1")).rejects.toThrow(/already linked to another/);
      expect(await entries(b)).toBe(MEW_DAILY);
      const race = await Promise.allSettled([wn(b, "MewWn3"), claim(c).then(() => wn(c, "mewwn3"))]);
      expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((await mewStats(db)).entries.whatnot).toEqual({ entries: 2 * MEW_WHATNOT, count: 2 });
      await expect(wn(b, "MewWn4", new Date(MEW_CLOSES_UTC))).rejects.toThrow(/closed/);
    });

    it("doesn't multiply on a Double Entry Day", async () => {
      const day = noon("2027-01-15");
      await claim(a, day);
      expect(await wn(a, "MewWn1", day)).toEqual({ entries: MEW_WHATNOT, replay: false });
      expect(await entries(a, day)).toBe(MEW_DAILY + MEW_WHATNOT);
    });

    it("uses a username Cardbit already has: one tap, but the invite first if it was never opened", async () => {
      const daily = (id: string, name: string, at: Date) => db.cardbitGiveawayPerson.create({ data: { shop: "cardbit-site", customerId: id, region: "TX", ageConfirmedAt: at, whatnotAt: at, whatnotUsername: name, whatnotUsernameKey: name.toLowerCase() } });
      await daily(a, "MewWnA", new Date("2026-12-20T18:00:00Z")); // before taps were stored
      await daily(b, "MewWnB", new Date("2026-12-24T18:00:00Z"));
      expect(await state(a)).toEqual({ state: "ready", name: "MewWnA" });
      expect(await state(b)).toEqual({ state: "join", name: "MewWnB" });
      await tap(b);
      expect(await state(b)).toEqual({ state: "ready", name: "MewWnB" });
      await claim(c);
      await expect(wn(c, "mewwna")).rejects.toThrow(/already linked to another/);
      expect(await wn(a)).toEqual({ entries: MEW_WHATNOT, replay: false }); // joins the drawing with the Daily Giveaway's state and age
      await db.siteWhatnotClaim.create({ data: { customerId: c, username: "MewWnC", usernameKey: "mewwnc", orderNumber: "1625180811", orderKey: "mewwn-order", state: "TX", bits: 2000 } });
      await tap(c);
      expect(await state(c)).toEqual({ state: "ready", name: "MewWnC" });
      await db.siteWhatnotClaim.update({ where: { customerId: c }, data: { status: "DENIED" } });
      expect(await state(c)).toEqual({ state: "name", name: null });
    });

    it("gives the same entries with the first postcard, once per person either way", async () => {
      const now = noon("2027-01-20"), log = (who: string, day: string) => logMailIn(db, "staff", postcard(who + mail, day), now);
      expect(await log("a", "2027-01-04")).toMatchObject({ status: "accepted", value: MEW_MAIL_IN + MEW_WHATNOT });
      expect(await log("a", "2027-01-15")).toMatchObject({ value: MEW_MAIL_IN * 2 });
      expect(await state(a, now)).toEqual({ state: "claimed", name: null });
      expect(await wn(a, "MewWn1", now)).toMatchObject({ replay: true });
      await claim(b, now), await wn(b, "MewWn2", now);
      expect(await log("b", "2027-01-04")).toMatchObject({ value: MEW_MAIL_IN });
      expect(await entries(b, now)).toBe(MEW_DAILY + MEW_WHATNOT + MEW_MAIL_IN);
    });

    it("tells everyone already entered once, and nobody else", async () => {
      await claim(a), await claim(b), await wn(b, "MewWn2");
      expect(await ensureMewNotice(db, a, DAY)).toMatchObject({ title: "New: +1,000 Mew Giveaway Entries", href: "/mew#mw-whatnot" });
      expect(await ensureMewNotice(db, a, DAY)).toBeNull();
      expect(await ensureMewNotice(db, b, DAY)).toBeNull();
      expect(await ensureMewNotice(db, a, noon("2027-01-15"))).toMatchObject({ title: "Double Entry Day: Mew Giveaway" });
    });

    it("is staff only until it's on: no step, entries, notice or postcard change for customers", async () => {
      vi.stubEnv("SITE_MEW_WHATNOT", "");
      const staff = { ...(await cust(c)), email: "emily@poke-collect.com" };
      await claim(a), await claim(c);
      expect([await state(a), await mewWhatnot(db, null, undefined, DAY)]).toEqual([null, null]);
      expect(await mewWhatnot(db, staff, undefined, DAY)).toEqual({ state: "join", name: null });
      await expect(wn(a, "MewWn1")).rejects.toThrow(/aren't available/);
      expect(await claimMewWhatnot(db, staff, "MewWn3", DAY)).toMatchObject({ entries: MEW_WHATNOT });
      expect(await ensureMewNotice(db, a, DAY)).toBeNull();
      expect(await logMailIn(db, "staff", postcard("a" + mail, "2027-01-04"), noon("2027-01-04"))).toMatchObject({ value: MEW_MAIL_IN });
      vi.stubEnv("SITE_MEW_WHATNOT", "off");
      expect(await mewWhatnot(db, staff, undefined, DAY)).toBeNull();
    });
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
