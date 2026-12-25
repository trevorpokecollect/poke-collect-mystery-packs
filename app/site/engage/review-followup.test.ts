import { describe, expect, it } from "vitest";
import { FOLLOWUP_DAYS, runReviewFollowups } from "./review-followup.server";
import { recordReviewAsk, reviewAskFor } from "./review-ask.server";
import { renderEmail } from "../email/templates";
import { shipmentNotifier } from "../email/outbox.server";
import { LogMailer } from "../email/mailer.server";

const ON = { SITE_REVIEW_FOLLOWUP: "on", CARDBIT_SITE_URL: "https://site.test" } as unknown as NodeJS.ProcessEnv;
const EVENING = new Date("2027-01-10T00:30:00Z"); // 6:30 PM CT
const ago = (days: number, from = EVENING) => new Date(from.getTime() - days * 86_400_000);

type Pkg = { id: string; customer: string; days: number; review?: boolean; status?: string };
type Row = { id: string; kind: string; to: string; subject: string; dedupeKey: string; payload: unknown; status: string; attempts: number; createdAt: Date };

/** In-memory stand-in for the few tables the job reads, with delivered emails already sent for each package. */
function world(pkgs: Pkg[], customers: Record<string, { closedAt?: Date; frozenAt?: Date; signupMethod?: string; optOut?: Date; optIn?: Date }> = {}) {
  const values = new Map<string, string>();
  const emails: Row[] = pkgs.map((p) => ({
    id: `e-${p.id}`, kind: "shipment_delivered", to: `${p.customer}@example.com`, subject: "", dedupeKey: `shipment_delivered:${p.id}`,
    payload: { shipmentId: p.id, cardCount: 1, trackingUrl: null, ...(p.review === undefined ? {} : { review: p.review }) },
    status: "SENT", attempts: 1, createdAt: ago(p.days),
  }));
  const db = {
    siteEmail: {
      findMany: async ({ where }: { where: { kind: string; status: string; createdAt: { gte: Date } } }) =>
        emails.filter((e) => e.kind === where.kind && e.status === where.status && e.createdAt >= where.createdAt.gte),
      create: async ({ data }: { data: Omit<Row, "id" | "status" | "attempts" | "createdAt"> }) => {
        if (emails.some((e) => e.dedupeKey === data.dedupeKey)) throw Object.assign(new Error("dup"), { code: "P2002" });
        const row: Row = { ...data, id: `n-${emails.length}`, status: "PENDING", attempts: 0, createdAt: EVENING };
        emails.push(row);
        return row;
      },
      updateMany: async () => ({ count: 1 }),
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => Object.assign(emails.find((e) => e.id === where.id)!, data),
      findUniqueOrThrow: async ({ where }: { where: { id?: string; dedupeKey?: string } }) => emails.find((e) => e.id === where.id || e.dedupeKey === where.dedupeKey)!,
    },
    siteShipment: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const p = pkgs.find((x) => x.id === where.id);
        return p ? { customerId: p.customer, status: p.status ?? "DELIVERED" } : null;
      },
      findFirst: async () => (pkgs[0] ? { id: pkgs[0].id, cardCount: 1 } : null),
    },
    siteCustomer: { findUnique: async ({ where }: { where: { id: string } }) => ({ closedAt: null, frozenAt: null, signupMethod: "email", ...customers[where.id] }) },
    siteMarketing: { findUnique: async ({ where }: { where: { customerId: string } }) => ({ emailOptInAt: customers[where.customerId]?.optIn ?? null, emailOptOutAt: customers[where.customerId]?.optOut ?? null }) },
    siteOpening: { count: async () => 0 },
    appValue: {
      findUnique: async ({ where }: { where: { key: string } }) => (values.has(where.key) ? { key: where.key, value: values.get(where.key)! } : null),
      upsert: async ({ where, create }: { where: { key: string }; create: { value: string } }) => values.set(where.key, create.value),
    },
  };
  const mailer = new LogMailer();
  const run = (now = EVENING, env = ON) => runReviewFollowups({ db: db as never, mailer, env }, now);
  return { db: db as never, mailer, run, to: () => mailer.sent.map((m) => m.to) };
}

describe("Trustpilot review email after delivery", () => {
  it("does nothing until SITE_REVIEW_FOLLOWUP=on", async () => {
    const w = world([{ id: "s1", customer: "a", days: 6, review: false }]);
    await w.run(EVENING, { CARDBIT_SITE_URL: "https://site.test" } as unknown as NodeJS.ProcessEnv);
    expect(w.to()).toEqual([]);
  });

  it("asks every customer once, 5 days after delivery", async () => {
    const w = world([
      { id: "s1", customer: "a", days: 5.1, review: false },
      { id: "s2", customer: "b", days: 6, review: false },
      { id: "s3", customer: "early", days: FOLLOWUP_DAYS - 0.1, review: false },
      { id: "s4", customer: "old", days: 15, review: false },
    ]);
    await w.run();
    expect(w.to().sort()).toEqual(["a@example.com", "b@example.com"]);
    await w.run();
    await w.run(new Date(EVENING.getTime() + 3_600_000));
    expect(w.to()).toHaveLength(2);
  });

  it("one ask per package: never when the delivered email already asked", async () => {
    const w = world([{ id: "s1", customer: "a", days: 6 }, { id: "s2", customer: "b", days: 6, review: true }]);
    await w.run();
    expect(w.to()).toEqual([]);
  });

  it("one ask per customer in 90 days: two packages, an older ask by email, or the on-site card", async () => {
    const w = world([
      { id: "s1", customer: "two", days: 7, review: false },
      { id: "s2", customer: "two", days: 6, review: false },
      { id: "s3", customer: "before", days: 40 },
      { id: "s4", customer: "before", days: 6, review: false },
      { id: "s5", customer: "card", days: 6, review: false },
    ]);
    await recordReviewAsk(w.db, "card", "packs30", "shown", ago(30));
    await w.run();
    expect(w.to()).toEqual(["two@example.com"]);
  });

  it("skips unsubscribed, closed, frozen and demo accounts, and packages that came back", async () => {
    const w = world(
      [
        ...["out", "closed", "frozen", "demo", "again"].map((c) => ({ id: `s-${c}`, customer: c, days: 6, review: false })),
        { id: "s-ret", customer: "ret", days: 6, review: false, status: "RETURNED" },
      ],
      { out: { optIn: ago(60), optOut: ago(3) }, closed: { closedAt: ago(1) }, frozen: { frozenAt: ago(1) }, demo: { signupMethod: "demo" }, again: { optOut: ago(60), optIn: ago(3) } },
    );
    await w.run();
    expect(w.to()).toEqual(["again@example.com"]);
  });

  it("only sends from 5 to 9 PM Central, summer and winter", async () => {
    for (const [iso, sends] of [
      ["2027-01-09T22:59:00Z", false], ["2027-01-09T23:00:00Z", true], ["2027-01-10T02:59:00Z", true], ["2027-01-10T03:00:00Z", false],
      ["2027-07-09T21:59:00Z", false], ["2027-07-09T22:00:00Z", true],
    ] as const) {
      const now = new Date(iso);
      const w = world([{ id: "s1", customer: "a", days: 6 + (EVENING.getTime() - now.getTime()) / 86_400_000, review: false }]);
      await w.run(now);
      expect(w.to().length === 1, iso).toBe(sends);
    }
  });

  it("while it's on, the delivered email and the on-site card leave the ask to it", async () => {
    const w = world([{ id: "s1", customer: "a", days: 1 }]);
    expect(await reviewAskFor(w.db, "a", {} as never, EVENING)).toMatchObject({ reason: "delivered" });
    expect(await reviewAskFor(w.db, "a", ON, EVENING)).toBeNull();
    const ship = { id: "new", toEmail: "c@example.com", cardCount: 2, trackingUrl: null, items: [] } as never;
    await shipmentNotifier({ db: w.db, mailer: w.mailer, env: ON })("shipment_delivered", ship);
    expect(w.mailer.sent[0].html).not.toContain("trustpilot");
    expect(w.mailer.sent[0].text).not.toMatch(/review/i);
    const off = world([]);
    await shipmentNotifier({ db: off.db, mailer: off.mailer, env: { CARDBIT_SITE_URL: "https://site.test" } as never })("shipment_delivered", ship);
    expect(off.mailer.sent[0].html).toContain("https://www.trustpilot.com/evaluate/cardbit.com");
  });

  it("the email is only a neutral ask: no reward, no Mail Day, no promo, no steering", () => {
    const r = renderEmail("review_request", { shipmentId: "s1" }, ON);
    expect(r.html).toContain("https://www.trustpilot.com/evaluate/cardbit.com");
    for (const words of [r.subject, r.preheader, r.text, r.html]) {
      expect(words).not.toMatch(/mail day|photo|bonus|reward|\b250\b|whatnot|5.star|five.star|positive|good review|if you.re happy|love/i);
    }
    expect(r.html).not.toContain("/packs\"");
  });
});
