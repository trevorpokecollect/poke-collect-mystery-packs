import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { currentCustomer } from "../core/auth.server";
import { QaError, issueQaSession } from "./qa-session.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const EMAIL = "support+qa-int@poke-collect.com";
const env = { SITE_QA_TOKEN: "t".repeat(40), SITE_QA_EMAILS: EMAIL } as NodeJS.ProcessEnv;

describe.skipIf(!url)("nightly check QA session issue", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    const c = await db.siteCustomer.findUnique({ where: { email: EMAIL } });
    if (c) await db.siteSession.deleteMany({ where: { customerId: c.id } });
  });
  afterAll(async () => { await db.$disconnect(); });

  it("signs the QA account in, marks the session and revokes old nightly sessions only", async () => {
    const r = await issueQaSession(db, EMAIL, new Request("https://x/", { headers: { "user-agent": "Playwright" } }), env);
    const req = new Request("https://x/", { headers: { cookie: `${r.cookie}=${r.token}` } });
    expect((await currentCustomer(db, req))?.email).toBe(EMAIL);
    const [s] = await db.siteSession.findMany({ where: { customerId: r.customerId } });
    expect(s.userAgent).toBe("qa:Playwright");
    // A two-day-old nightly session is revoked by the next issue; a normal session is left alone.
    await db.siteSession.update({ where: { id: s.id }, data: { createdAt: new Date(Date.now() - 48 * 3600e3) } });
    const normal = await db.siteSession.create({ data: { id: "normal-" + Date.now(), customerId: r.customerId, userAgent: "Safari", expiresAt: new Date(Date.now() + 864e5), createdAt: new Date(Date.now() - 48 * 3600e3) } });
    await issueQaSession(db, EMAIL, new Request("https://x/"), env);
    expect((await db.siteSession.findUniqueOrThrow({ where: { id: s.id } })).revokedAt).not.toBeNull();
    expect((await db.siteSession.findUniqueOrThrow({ where: { id: normal.id } })).revokedAt).toBeNull();
  });

  it("refuses an unlisted email without creating anything", async () => {
    await expect(issueQaSession(db, "support+nobody@poke-collect.com", new Request("https://x/"), env)).rejects.toBeInstanceOf(QaError);
    expect(await db.siteCustomer.findUnique({ where: { email: "support+nobody@poke-collect.com" } })).toBeNull();
  });
});
