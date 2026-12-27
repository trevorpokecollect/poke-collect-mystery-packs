// The big Whatnot button in the Daily Giveaway window (Dec 26 2026): who gets it, and remembering the tap.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SITE_GIVEAWAY_SHOP } from "../../giveaway/site-rates.server";
import { outboundTarget } from "../analytics/track.server";
import { offerMode } from "./buyer-offers";
import { WHATNOT_STEP_PLACE, claimPreview, claimWaits, whatnotStep, whatnotStepPreview } from "./whatnot-step.server";

const view = { signedIn: true, whatnotDone: false, whatnotNameNeeded: true };
const INVITE = "https://whatnot.com/invite/pokecollectcards";

describe("the big Whatnot button", () => {
  it("is staff only until it is turned on", () => {
    expect([offerMode("whatnot-step", {}), offerMode("whatnot-step", { SITE_WHATNOT_STEP: "on" }), offerMode("whatnot-step", { SITE_WHATNOT_STEP: "off" })]).toEqual(["staff", "on", "off"]);
  });

  it("counts its taps under its own name and leaves the other invite links by page", () => {
    expect(outboundTarget(INVITE, "/", WHATNOT_STEP_PLACE)).toEqual({ dest: "whatnot-invite", place: WHATNOT_STEP_PLACE });
    for (const junk of [undefined, null, "", "has space", "<b>", "x".repeat(61), 7]) expect(outboundTarget(INVITE, "/packs", junk)).toEqual({ dest: "whatnot-invite", place: "/packs" });
    expect(outboundTarget("https://poke-collect.com/apps/buylist?utm_campaign=account-menu", "/")?.place).toBe("account-menu");
  });

  // The invite must stay the plain link: anything added to it could cost the referral.
  it("opens the plain invite and carries that name", () => {
    const html = readFileSync(new URL("../partials/giveaway.html", import.meta.url), "utf8");
    const link = html.match(/<a [^>]*data-cbg-act="wn-join"[^>]*>/)?.[0] ?? "";
    expect(link).toContain(`href="${INVITE}"`);
    expect(link).toContain(`data-place="${WHATNOT_STEP_PLACE}"`);
    expect(html).toMatch(/data-cbg-wn-step hidden/);
  });

  it("previews as a new account for staff only", () => {
    const done = { ...view, whatnotDone: true, entered: true, claimed: ["whatnot"], total: 140 };
    expect(whatnotStepPreview(done, { id: "s", email: "emily@poke-collect.com" }, {} as NodeJS.ProcessEnv)).toMatchObject({ whatnotDone: false, entered: false, claimed: [], total: 0, whatnotStep: { opened: false, preview: true } });
    expect(whatnotStepPreview(done, { id: "c", email: "fan@wnstep.test" }, { SITE_WHATNOT_STEP: "on" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(whatnotStepPreview(done, { id: "s", email: "emily@poke-collect.com" }, { SITE_WHATNOT_STEP: "off" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(whatnotStepPreview(done, null)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const env = (v?: string) => ({ SITE_WHATNOT_STEP: v }) as unknown as NodeJS.ProcessEnv;

describe.skipIf(!url)("who gets the big Whatnot button", () => {
  const fan = { id: "wnstep-fan", email: "fan@wnstep.test" }, staff = { id: "wnstep-staff", email: "emily@poke-collect.com" };
  const wipe = async () => {
    await db.siteOutboundClick.deleteMany({ where: { visitorId: { startsWith: "wnstepvisitor" } } });
    await db.cardbitGiveawayPerson.deleteMany({ where: { customerId: { in: [fan.id, staff.id] } } });
  };
  const tap = (customerId: string, dest = "whatnot-invite", createdAt = new Date()) => db.siteOutboundClick.create({ data: { visitorId: "wnstepvisitor0001", customerId, dest, place: "/", createdAt } });
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("customers keep today's step until it is turned on", async () => {
    expect(await whatnotStep(db, fan, view, { env: env() })).toBeNull();
    expect(await whatnotStep(db, null, view, { env: env("on") })).toBeNull();
    expect(await whatnotStep(db, staff, view, { env: env() })).toEqual({ opened: false });
    expect(await whatnotStep(db, fan, view, { env: env("on") })).toEqual({ opened: false });
    expect(await whatnotStep(db, staff, view, { env: env("off") })).toBeNull();
  });

  it("goes away once the step is done, and where no username is asked for", async () => {
    expect(await whatnotStep(db, staff, { ...view, whatnotDone: true }, { env: env() })).toBeNull();
    expect(await whatnotStep(db, staff, { ...view, whatnotNameNeeded: false }, { env: env() })).toBeNull();
  });

  it("remembers this account's own tap on the invite for 30 days", async () => {
    await tap("someone-else");
    await tap(staff.id, "whatnot-shop");
    await tap(staff.id, "whatnot-invite", new Date(Date.now() - 31 * 86_400_000));
    expect(await whatnotStep(db, staff, view, { env: env() })).toEqual({ opened: false });
    await tap(staff.id);
    expect(await whatnotStep(db, staff, view, { env: env() })).toEqual({ opened: true });
  });

  it("counts a tap made in this browser before signing in, but not another account's", async () => {
    const request = new Request("https://cardbit.com/api/giveaway", { headers: { cookie: "cb_vid=wnstepvisitor0001" } });
    await tap("someone-else");
    expect(await whatnotStep(db, staff, view, { env: env(), request })).toEqual({ opened: false });
    await db.siteOutboundClick.create({ data: { visitorId: "wnstepvisitor0001", dest: "whatnot-invite", place: "/whatnot-bonus" } });
    expect(await whatnotStep(db, staff, view, { env: env(), request })).toEqual({ opened: true });
    expect(await whatnotStep(db, staff, view, { env: env() })).toEqual({ opened: false });
  });

  it("opens the claim form right away for an account that is already past the invite", async () => {
    const request = new Request("https://cardbit.com/whatnot-bonus"), waits = () => claimWaits(db, fan, request, env("on"));
    const person = (shop: string, whatnotAt: Date | null) => db.cardbitGiveawayPerson.create({ data: { shop, customerId: fan.id, region: "TX", ageConfirmedAt: new Date(), whatnotAt } });
    // The giveaway's Whatnot step: only cardbit.com's own, and only once it is finished.
    await person("another-shop", new Date());
    await person(SITE_GIVEAWAY_SHOP, null);
    expect(await waits()).toBe(true);
    await db.cardbitGiveawayPerson.updateMany({ where: { shop: SITE_GIVEAWAY_SHOP, customerId: fan.id }, data: { whatnotAt: new Date("2026-12-06T18:00:00Z") } });
    expect(await waits()).toBe(false);
    // Poke-Collect's Whatnot Shop: this account's own visit, in the last 30 days.
    await wipe();
    await tap("someone-else", "whatnot-shop");
    await tap(fan.id, "whatnot-shop", new Date(Date.now() - 31 * 86_400_000));
    expect(await waits()).toBe(true);
    await tap(fan.id, "whatnot-shop");
    expect(await waits()).toBe(false);
  });

  it("holds the bonus page's claim form for the tap, and never when the lookup fails", async () => {
    const request = new Request("https://cardbit.com/whatnot-bonus");
    expect(await claimWaits(db, fan, request, env())).toBe(false);
    expect(await claimWaits(db, fan, request, env("on"))).toBe(true);
    expect(await claimWaits(db, staff, request, env())).toBe(true);
    await tap(fan.id);
    expect(await claimWaits(db, fan, request, env("on"))).toBe(false);
    const broken = { siteOutboundClick: { findFirst: () => Promise.reject(new Error("down")) } } as unknown as PrismaClient;
    expect(await claimWaits(broken, staff, request, env())).toBe(false);
    const preview = new Request("https://cardbit.com/whatnot-bonus?whatnot=preview");
    expect([claimPreview(staff, preview, env()), claimPreview(fan, preview, env("on")), claimPreview(staff, request, env())]).toEqual([true, false, false]);
  });
});
