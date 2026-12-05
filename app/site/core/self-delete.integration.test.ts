import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { postLedger } from "./ledger.server";
import { SelfDeleteError, deleteSummary, selfDeleteAccount } from "./self-delete.server";
import { redeemWebLink, startWebLink, validWebPath } from "./app-handoff.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const EMAIL = "self-delete@test.cardbit";

describe("web link paths", () => {
  it("allows only first-party paths", () => {
    expect(validWebPath("/cardbits?cb_buy=10000")).toBe(true);
    expect(validWebPath("/pass#join")).toBe(true);
    for (const bad of ["//evil.test/x", "https://evil.test", "cardbits", "/a b", "/x\\y", "/" + "a".repeat(300), 5]) expect(validWebPath(bad)).toBe(false);
  });
});

describe.skipIf(!url)("self delete + web link", () => {
  let id = "";
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    const old = await db.siteCustomer.findMany({ where: { OR: [{ email: EMAIL }, { email: { endsWith: "@erased.cardbit.invalid" } }] } });
    const ids = old.map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { actor: "customer:self" } });
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: "sd:" } } });
    await db.siteStaffAction.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteLedger.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteWallet.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteAppHandoff.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSession.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    id = (await db.siteCustomer.create({ data: { email: EMAIL } })).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  const copy = (n: number, status: string) =>
    db.siteCopy.create({
      data: {
        receiptKey: `sd:${id}:${n}`, printingKey: `sd${n}`, title: "t", game: "pokemon", setName: "Obsidian Flames", number: `${n}`,
        name: `Card ${n}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: `sd${id}${n}`, faceKey: `sd${id}${n}`,
        status, ownerId: id, image: "https://tcgplayer-cdn.tcgplayer.com/x.jpg",
      },
    });
  const deps = () => ({ cancelPlan: vi.fn(async () => {}), unsubscribe: vi.fn(async () => ({})) });

  it("needs DELETE and the give-up box when cards are in the vault, then erases and returns cards to stock", async () => {
    await postLedger(db, { customerId: id, delta: 2_500, kind: "TOPUP", idempotencyKey: `sd:${id}` });
    await copy(1, "VAULTED");
    await copy(2, "VAULTED");
    expect(await deleteSummary(db, id)).toEqual({ balance: 2_500, vaulted: 2, shipping: 0 });
    const c = { id, email: EMAIL };
    await expect(selfDeleteAccount(db, c, { confirm: "nope", giveUpCards: true }, deps())).rejects.toBeInstanceOf(SelfDeleteError);
    await expect(selfDeleteAccount(db, c, { confirm: "delete", giveUpCards: false }, deps())).rejects.toBeInstanceOf(SelfDeleteError);
    const d = deps();
    const r = await selfDeleteAccount(db, c, { confirm: " delete ", giveUpCards: true }, d);
    expect(r).toEqual({ cardsGivenUp: 2, cardbitsForfeited: 2_500 });
    expect(d.cancelPlan).toHaveBeenCalledWith(id);
    expect(d.unsubscribe).toHaveBeenCalledWith(EMAIL);
    const after = await db.siteCustomer.findUnique({ where: { id } });
    expect(after?.closedAt).toBeTruthy();
    expect(after?.email).toBe(`${id}@erased.cardbit.invalid`);
    const copies = await db.siteCopy.findMany({ where: { receiptKey: { startsWith: `sd:${id}:` } } });
    expect(copies.every((x) => x.status === "DRAFT" && x.ownerId === null && x.autoRestock)).toBe(true);
    expect(await db.siteCopyEvent.count({ where: { actor: "customer:self" } })).toBe(2);
  });

  it("refuses while a shipment is being packed and touches nothing", async () => {
    await copy(1, "SHIP_LOCKED");
    const d = deps();
    await expect(selfDeleteAccount(db, { id, email: EMAIL }, { confirm: "DELETE", giveUpCards: true }, d)).rejects.toThrow(/being packed/);
    expect(d.cancelPlan).not.toHaveBeenCalled();
    expect((await db.siteCustomer.findUnique({ where: { id } }))?.closedAt).toBeNull();
  });

  it("stops before erasing when the plan can't be canceled", async () => {
    const d = { cancelPlan: vi.fn(async () => { throw new SelfDeleteError("processor down"); }), unsubscribe: vi.fn(async () => ({})) };
    await expect(selfDeleteAccount(db, { id, email: EMAIL }, { confirm: "DELETE", giveUpCards: false }, d)).rejects.toThrow("processor down");
    expect((await db.siteCustomer.findUnique({ where: { id } }))?.closedAt).toBeNull();
  });

  it("web link: works once, only for its path, only within 60 seconds", async () => {
    const a = await startWebLink(db, id, "/cardbits?cb_buy=10000");
    const code = new URL("https://x.test" + a.path).searchParams.get("code")!;
    await expect(redeemWebLink(db, code, "/pass")).rejects.toThrow();
    expect((await redeemWebLink(db, code, "/cardbits?cb_buy=10000")).customer.id).toBe(id);
    await expect(redeemWebLink(db, code, "/cardbits?cb_buy=10000")).rejects.toThrow();
    const b = await startWebLink(db, id, "/pass");
    await db.siteAppHandoff.updateMany({ where: { customerId: id, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(redeemWebLink(db, b.code, "/pass")).rejects.toThrow();
    await expect(startWebLink(db, id, "//evil.test")).rejects.toThrow();
  });
});
