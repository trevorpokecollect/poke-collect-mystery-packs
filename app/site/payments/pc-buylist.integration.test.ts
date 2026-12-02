import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf } from "../core/ledger.server";
import { confirmSiteAge } from "../core/age.server";
import { buylistCredits, checkAccount, creditPayout, pcBuylistAuthorized, PcBuylistError } from "./pc-buylist.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const SECRET = "s".repeat(40);

describe("pcBuylistAuthorized", () => {
  const env = { CARDBIT_SITE: "on", PC_BUYLIST_SECRET: SECRET } as unknown as NodeJS.ProcessEnv;
  const req = (auth: string, tag = "buylist") => new Request("https://x/internal/pc-buylist", { method: "POST", headers: { authorization: auth, "x-poke-collect": tag } });
  it("needs the secret and the header", () => {
    expect(pcBuylistAuthorized(req(`Bearer ${SECRET}`), env)).toBe(true);
    expect(pcBuylistAuthorized(req(`Bearer ${SECRET}x`), env)).toBe(false);
    expect(pcBuylistAuthorized(req(`Bearer ${SECRET}`, "other"), env)).toBe(false);
    expect(pcBuylistAuthorized(req(`Bearer ${SECRET}`), { ...env, PC_BUYLIST_SECRET: "short" })).toBe(false);
    expect(pcBuylistAuthorized(req(`Bearer ${SECRET}`), { ...env, CARDBIT_SITE: "off" })).toBe(false);
  });
});

describe.skipIf(!url)("Poke-Collect buylist Cardbits payouts", () => {
  let ok: { id: string };
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@pcbl.test" } }, select: { id: true } })).map((c) => c.id);
    await db.siteLedger.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: ids } } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  beforeEach(async () => {
    await wipe();
    ok = await db.siteCustomer.create({ data: { email: "ok@pcbl.test" } });
    await confirmSiteAge(db, ok.id, "signup");
    await db.siteCustomer.create({ data: { email: "kid@pcbl.test" } });
    const closed = await db.siteCustomer.create({ data: { email: "closed@pcbl.test", closedAt: new Date() } });
    await confirmSiteAge(db, closed.id, "signup");
  });
  afterAll(async () => { await wipe(); await db.$disconnect(); });

  it("checks the account, age, status and state", async () => {
    expect(await checkAccount(db, { email: " OK@pcbl.test ", state: "TX" })).toMatchObject({ eligible: true });
    expect(await checkAccount(db, { email: "ok@pcbl.test", state: "wa" })).toMatchObject({ eligible: false, reason: "excluded_state" });
    expect(await checkAccount(db, { email: "nobody@pcbl.test" })).toMatchObject({ eligible: false, reason: "no_account" });
    expect(await checkAccount(db, { email: "kid@pcbl.test" })).toMatchObject({ eligible: false, reason: "age" });
    expect(await checkAccount(db, { email: "closed@pcbl.test" })).toMatchObject({ eligible: false, reason: "closed" });
  });

  it("credits once per payout key as a BUYLIST row", async () => {
    const body = { email: "ok@pcbl.test", state: "TX", cents: 6000, key: "sub_abc123:cardbits", reference: "PC-AB12" };
    const first = await creditPayout(db, body);
    const again = await creditPayout(db, body);
    expect(first).toMatchObject({ cardbits: 6000, replay: false });
    expect(again).toMatchObject({ cardbits: 6000, replay: true, ledgerId: first.ledgerId });
    expect(await balanceOf(db, ok.id)).toBe(6000);
    const row = await db.siteLedger.findUniqueOrThrow({ where: { id: first.ledgerId } });
    expect(row).toMatchObject({ kind: "BUYLIST", ref: "pc-buylist:PC-AB12", note: "Poke-Collect Buylist PC-AB12" });
    const month = await buylistCredits(db, new Date(Date.now() - 60_000), new Date(Date.now() + 60_000));
    expect(month.filter((r) => r.email === "ok@pcbl.test")).toEqual([expect.objectContaining({ reference: "PC-AB12", cents: 6000 })]);
  });

  it("refuses bad amounts, keys and ineligible accounts", async () => {
    const base = { email: "ok@pcbl.test", cents: 100, key: "sub_abc123:cardbits", reference: "PC-AB12" };
    await expect(creditPayout(db, { ...base, cents: 12.5 })).rejects.toBeInstanceOf(PcBuylistError);
    await expect(creditPayout(db, { ...base, cents: 0 })).rejects.toBeInstanceOf(PcBuylistError);
    await expect(creditPayout(db, { ...base, key: "x" })).rejects.toBeInstanceOf(PcBuylistError);
    await expect(creditPayout(db, { ...base, state: "NV" })).rejects.toMatchObject({ code: "excluded_state" });
    await expect(creditPayout(db, { ...base, email: "kid@pcbl.test" })).rejects.toMatchObject({ code: "age" });
    expect(await balanceOf(db, ok.id)).toBe(0);
  });
});
