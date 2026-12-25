import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { assertAllowedRegion, RegionBlocked, stateCode } from "./region.server";
import { cardsUntilFree, parcelFor, processBy, shippingFee } from "./shipping/policy";
import { DEFAULT_SERVICES, parseAddress, pickRate, ShippingError, statusFromTracking } from "./shipping/service.server";
import { inlineTextColors, renderEmail, unwrappedText, type EmailData, type EmailKind } from "./email/templates";
import { ResendMailer, MailRejected } from "./email/mailer.server";
import type { Rate } from "./shipping/shippo.server";

const okBilling = { country: "US", state: "TX" };

describe("region guard", () => {
  it("allows an ordinary US state", async () => {
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling })).resolves.toEqual({ ipChecked: false, ipRegion: null });
  });
  it.each(["HI", "ID", "NV", "UT", "WA", "wa"])("blocks billing in %s", async (st) => {
    await expect(assertAllowedRegion({ action: "pack_purchase", billing: { country: "US", state: st } })).rejects.toMatchObject({
      code: "EXCLUDED_STATE",
      source: "billing",
    });
  });
  it("blocks non-US billing and unknown states", async () => {
    await expect(assertAllowedRegion({ action: "topup", billing: { country: "CA", state: "ON" } })).rejects.toMatchObject({ code: "NOT_US" });
    await expect(assertAllowedRegion({ action: "topup", billing: { country: "US", state: "PR" } })).rejects.toMatchObject({ code: "UNKNOWN_STATE" });
  });
  it("requires and checks the delivery address for shipping", async () => {
    await expect(assertAllowedRegion({ action: "shipping", billing: okBilling })).rejects.toBeInstanceOf(RegionBlocked);
    await expect(
      assertAllowedRegion({ action: "shipping", billing: okBilling, shipping: { country: "US", state: "WA" } }),
    ).rejects.toMatchObject({ code: "EXCLUDED_STATE", source: "shipping" });
  });
  it("blocks by IP country and state, ignores lookup failures and private IPs", async () => {
    const geo = async (ip: string) =>
      ip === "1.1.1.1" ? { country: "US", region: "NV" } : ip === "2.2.2.2" ? { country: "GB" } : ip === "3.3.3.3" ? { country: "US", region: "TX" } : null;
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling, ip: "1.1.1.1" }, geo)).rejects.toMatchObject({ code: "IP_EXCLUDED_STATE" });
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling, ip: "2.2.2.2" }, geo)).rejects.toMatchObject({ code: "IP_NOT_US" });
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling, ip: "3.3.3.3" }, geo)).resolves.toEqual({ ipChecked: true, ipRegion: "TX" });
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling, ip: "9.9.9.9" }, geo)).resolves.toMatchObject({ ipChecked: false });
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling, ip: "10.0.0.4" }, geo)).resolves.toMatchObject({ ipChecked: false });
    const broken = async () => { throw new Error("down"); };
    await expect(assertAllowedRegion({ action: "topup", billing: okBilling, ip: "3.3.3.3" }, broken)).resolves.toMatchObject({ ipChecked: false });
  });
  it("maps state names", () => {
    expect(stateCode("New York")).toBe("NY");
    expect(stateCode("tx")).toBe("TX");
    expect(stateCode("Atlantis")).toBeNull();
  });
});

describe("shipping policy", () => {
  it("charges $6 or 600 Cardbits up to 30 cards, free over 30", () => {
    expect(shippingFee(1, "CARDBITS")).toEqual({ kind: "CARDBITS", bits: 600, cents: 0 });
    expect(shippingFee(29, "USD")).toEqual({ kind: "USD", bits: 0, cents: 600 });
    expect(shippingFee(30, "CARDBITS")).toEqual({ kind: "FREE", bits: 0, cents: 0 });
    expect(shippingFee(2, "CARDBITS", 9_999).kind).toBe("CARDBITS");
    expect(shippingFee(2, "CARDBITS", 10_000)).toEqual({ kind: "FREE", bits: 0, cents: 0 });
    expect(cardsUntilFree(29)).toBe(1);
    expect(cardsUntilFree(30)).toBe(0);
    expect(() => shippingFee(0, "USD")).toThrow();
    expect(() => shippingFee(1.5, "USD")).toThrow();
  });
  it("promises processing within 48 hours", () => {
    const t = new Date("2026-11-25T00:00:00Z");
    expect(processBy(t).toISOString()).toBe("2026-11-27T00:00:00.000Z");
  });
  it("sizes parcels by card count", () => {
    expect(parcelFor(1, {}).template).toBe("mailer-small");
    expect(parcelFor(30, {}).template).toBe("mailer-large");
    expect(parcelFor(100, {}).template).toBe("box-small");
    expect(parcelFor(10, {}).weightOz).toBe(4);
  });
  it("picks the preferred service, cheapest first", () => {
    const r = (token: string, cents: number) => ({ rateId: token + cents, serviceToken: token, amountCents: cents }) as Rate;
    // Default: cheapest of everything, like Shopify.
    expect(pickRate([r("usps_priority", 900), r("ups_ground", 470), r("usps_ground_advantage", 480)])?.rateId).toBe("ups_ground470");
    expect(pickRate([r("fedex_2day", 2000)])?.rateId).toBe("fedex_2day2000");
    expect(pickRate([])).toBeNull();
    // Configured preference list (CARDBIT_SHIP_SERVICES).
    expect(pickRate([r("usps_priority", 900), r("usps_ground_advantage", 520), r("usps_ground_advantage", 480)], DEFAULT_SERVICES)?.rateId).toBe("usps_ground_advantage480");
    expect(pickRate([r("fedex_2day", 2000)], DEFAULT_SERVICES)).toBeNull();
  });
  it("maps carrier tracking to shipment status", () => {
    expect(statusFromTracking("PRE_TRANSIT")).toBeNull();
    expect(statusFromTracking("TRANSIT")).toBe("IN_TRANSIT");
    expect(statusFromTracking("FAILURE")).toBe("EXCEPTION");
  });
  it("validates the typed address", () => {
    expect(parseAddress({ name: " Ash ", street1: "1 Main", city: "Austin", state: "tx", zip: "78701" })).toMatchObject({
      name: "Ash",
      state: "TX",
      country: "US",
    });
    try {
      parseAddress({ name: "", street1: "", city: "", state: "Texas", zip: "7870" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ShippingError);
      expect((e as ShippingError).details).toHaveLength(5);
    }
  });
});

const samples: { [K in EmailKind]: EmailData[K] } = {
  signin_code: { code: "482913", minutes: 10 },
  topup_receipt: { orderId: "ord_1", paidCents: 10000, bits: 10000, bonusBits: 500, balanceBits: 12500, paymentLabel: "Visa •4242" },
  pack_receipt: { orderId: "ord_2", lines: [{ name: "Booster Pack", quantity: 2, bits: 2598 }], totalBits: 2598, balanceBits: 9902 },
  pack_opened: { packName: "Gold Pack", cards: [{ title: "Charizard <ex> 199/165", offerBits: 4800 }, { title: "Pikachu 173" }] },
  giveaway_won: { day: "2026-12-14", kind: "card", title: "Umbreon VMAX 215/203", image: "https://example.com/u.jpg", bits: 9000 },
  buyback_confirmation: { cards: [{ title: "Slowking 14", bits: 1200 }], totalBits: 1200, balanceBits: 2400 },
  shipment_created: {
    shipmentId: "shp_1",
    cards: ["Aipom 026", "Clefairy 184"],
    feeKind: "CARDBITS",
    processBy: "2026-11-27T00:00:00Z",
    address: { name: "Ash K", street1: "1 Main St", city: "Austin", state: "TX", zip: "78701" },
  },
  shipment_shipped: { shipmentId: "shp_1", cards: ["Aipom 026"], carrier: "usps", trackingNumber: "9400100000000000000000", trackingUrl: "https://tools.usps.com/x" },
  shipment_delivered: { shipmentId: "shp_1", cardCount: 2, trackingUrl: null },
  review_request: { shipmentId: "shp_1" },
  plan_payment: { paymentId: "pay_1", first: true, tierName: "Pro", paidCents: 4999, bits: 4999, bonusBits: 151, balanceBits: 5150, renewsAt: "2026-12-25T18:00:00Z" },
  plan_canceled: { tierName: "Pro", perksUntil: "2026-12-25T18:00:00Z", byBreak: false },
  want_restock: { cards: [{ title: "Umbreon ex 161/131", href: "https://site.test/chase/x", where: "In the Gold pack pool" }] },
  welcome_expiring: { cards: ["Pikachu <ex> 173", "Aipom 026"], deadline: "Sunday, January 4 at 11:00 AM CT", days: 30 },
  referral_paid: { bits: 500, friend: false, balanceBits: 1700 },
  leaderboard_prize: { week: "2026-12-07", label: "Dec 7-13", rank: 1, bits: 5000, balanceBits: 6700 },
  gift_card: { code: "GIFT-ABCD-EFGH-JK23", bits: 5000, fromName: "Sam <b>", recipientName: "Ash", message: "Happy holidays & good pulls!", design: "winter" },
  gift_receipt: { orderId: "top_1", paidCents: 5000, paymentLabel: "Paid Securely Through Stripe", bits: 5000, recipientEmail: "ash@example.com", deliverOn: "Fri, December 25, 2026", held: false, maskedCode: "GIFT-••••-••••-JK23" },
  vault_export: { cards: 3, slabs: 1, noId: 0, filename: "cardbit-vault.csv", csv: "a,b\n1,2" },
  money_alert: { lines: [{ level: "critical", text: "Booster Mystery Box is positive-loop <b>" }, { level: "warning", text: "Gold is at 104% EV" }], checkedAt: "Dec 16, 10:40 AM CT" },
  grail_escape_alert: { day: "2026-12-21", startsAt: "Mon 9:00 PM CT", packs: [{ title: "Gold <Pack>", minBits: 46719, capBits: 56360, topChaseBits: 37375 }, { title: "Crown Pack", minBits: 27094, capBits: 20000, topChaseBits: 21675 }] },
  trade_want: { cards: [{ title: "Umbreon ex 161/131", by: "ashk", image: "https://example.com/u.jpg" }] },
  pack_gift: { fromName: "Sam <b>", recipientName: "Ash", packName: "Gold Pack", slug: "gold", message: "Happy holidays & good pulls!", link: "https://cardbit.com/gift/ABCDEFGHJKLMNPQRSTUVWXYZ", days: 30 },
};

describe("email templates", () => {
  for (const kind of Object.keys(samples) as EmailKind[]) {
    it(`renders ${kind}`, () => {
      const r = renderEmail(kind, samples[kind] as never, { CARDBIT_SITE_URL: "https://site.test" });
      expect(r.subject.length).toBeGreaterThan(5);
      expect(r.html).toContain("cardbit");
      // Trevor: no Poke-Collect branding in Cardbit emails.
      expect(r.html).not.toContain("Hosted by Poke-Collect");
      expect(r.text).not.toContain("Hosted by Poke-Collect");
      expect(r.text).toContain("support@cardbit.com");
      expect(r.html).not.toMatch(/\$\d+\.\d\d.*retail/i);
      expect(r.html).not.toContain("<ex>");
    });
  }
  // Gmail on iPhone dark mode turns colored live text pink and hides labels on live buttons (Dec 8 2026 sign-in code
  // screenshot). Colored words and every button must be pictures; live text stays white or gray.
  for (const kind of Object.keys(samples) as EmailKind[]) {
    it(`${kind} is safe in Gmail dark mode`, () => {
      const variants = [samples[kind] as never];
      if (kind === "signin_code") variants.push({ code: "482913", minutes: 10, email: "a@example.com" } as never);
      for (const v of variants) {
        const html = renderEmail(kind, v, { CARDBIT_SITE_URL: "https://site.test" }).html;
        expect(html).not.toMatch(/(?<![-\w])color:\s*#(00e6e1|ffb65c|062022)/i);
        expect(html).not.toContain('class="btn');
        // Gmail drops the whole <style> (and with it the dark-mode blend) on an @import or a squeezed "@media(":
        // white text came out dark gray (Trevor, Dec 14 2026). One style block, Klaviyo-normalized.
        const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
        expect(styles).toHaveLength(1);
        expect(styles[0]).not.toContain("@import");
        expect(styles[0]).not.toMatch(/@media\(/);
        expect(styles[0]).toContain("u + .body .gd");
        expect(styles[0].length).toBeLessThan(8000);
        // Every visible word sits in a gs/gd pair, and no list markers (Gmail darkens what the blend can't reach).
        expect(unwrappedText(html)).toEqual([]);
        // A reply drops the style block and the classes: every word must then fall back to the readable gray, not
        // white, which Gmail turns near-black (customer's reply, Dec 24 2026). The bright color sits in the block.
        expect(inlineTextColors(html)).toEqual(["#8c8c8c"]);
        expect(html).not.toMatch(/<img[^>]*(?<![-\w])color:\s*#(?!8c8c8c)/i);
        const used = new Set([...html.matchAll(/<span class="(t[a-z])">/g)].map((m) => m[1]));
        // The delivery and review emails are all pictures plus the gray footer, so it has no bright text.
        if (kind !== "shipment_delivered" && kind !== "review_request") expect(used.size).toBeGreaterThan(0);
        for (const c of used) expect(styles[0]).toMatch(new RegExp(`\\.${c} \\{ color: #[0-9a-f]{6}; \\}`, "i"));
        expect(html).not.toMatch(/<(ol|ul|li)\b/);
        expect(html).not.toMatch(/src="\//);
        for (const [, file] of html.matchAll(/assets\/email\/(cb-[a-z0-9-]+\.png)/g)) {
          expect(existsSync(join(process.cwd(), "public/site/assets/email", file)), file).toBe(true);
        }
      }
    });
  }
  it("escapes card titles and uses Cardbits wording", () => {
    const r = renderEmail("pack_opened", samples.pack_opened, {});
    expect(r.html).toContain("Charizard &lt;ex&gt;");
    expect(r.html).toContain("4,800 Cardbits");
  });
  it("plan receipts carry the auto-renewal terms and how to cancel", () => {
    const r = renderEmail("plan_payment", samples.plan_payment, { CARDBIT_SITE_URL: "https://site.test" });
    expect(r.subject).toBe("Welcome To Pack Pass Pro");
    for (const t of [r.html, r.text]) {
      expect(t).toContain("renews automatically every month at $49.99");
      expect(t).toContain("December 25, 2026");
      expect(t).toContain("https://site.test/pass");
      expect(t).toContain("support@cardbit.com");
    }
    expect(renderEmail("plan_payment", { ...samples.plan_payment, first: false }, {}).subject).toBe("Receipt: Pack Pass Pro Renewed");
    const c = renderEmail("plan_canceled", { ...samples.plan_canceled, byBreak: true }, {});
    expect(c.text).toContain("Because you started a break");
    expect(c.html).not.toContain("See Plans");
  });
  it("labels shipping fee per policy", () => {
    expect(renderEmail("shipment_created", { ...samples.shipment_created, feeKind: "FREE" }, {}).html).toContain("Free shipping");
  });
});

describe("Resend mailer", () => {
  it("sends with an idempotency key and maps 422 to MailRejected", async () => {
    const calls: RequestInit[] = [];
    const ok = (async (_u: string, init: RequestInit) => {
      calls.push(init);
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    }) as unknown as typeof fetch;
    const m = new ResendMailer("re_x", "Cardbit <support@cardbit.com>", "support@cardbit.com", ok);
    await expect(m.send({ to: "a@b.co", subject: "s", html: "h", text: "t", idempotencyKey: "k1" })).resolves.toEqual({ id: "em_1" });
    expect((calls[0].headers as Record<string, string>)["Idempotency-Key"]).toBe("k1");
    const bad = (async () => new Response(JSON.stringify({ message: "invalid to" }), { status: 422 })) as unknown as typeof fetch;
    await expect(new ResendMailer("re_x", "f", "r", bad).send({ to: "x", subject: "s", html: "h", text: "t", idempotencyKey: "k" })).rejects.toBeInstanceOf(MailRejected);
  });
});

describe("leaderboard_prize email art", () => {
  it("has baked art for every prize rank and the ladder picture matches the prizes", async () => {
    const { WEEKLY_PRIZES } = await import("../lib/cardbit-leaderboard.server");
    // cb-lb-ladder.png and cb-head-lb-N.png are drawn by design/site-email/make-leaderboard-art.py with these amounts.
    expect(WEEKLY_PRIZES).toEqual([5000, 3000, 2000, 1000, 1000, 500, 500, 500, 500, 500]);
    for (let rank = 1; rank <= WEEKLY_PRIZES.length; rank++) {
      const html = renderEmail("leaderboard_prize", { week: "2026-12-07", label: "Dec 7-13", rank, bits: WEEKLY_PRIZES[rank - 1], balanceBits: 9000 }, { CARDBIT_SITE_URL: "https://site.test" }).html;
      expect(html).toContain(`cb-head-lb-${rank}.png`);
      for (const [, file] of html.matchAll(/assets\/email\/(cb-[a-z0-9-]+\.(?:png|jpg))/g)) {
        expect(existsSync(join(process.cwd(), "public/site/assets/email", file)), file).toBe(true);
      }
    }
  });
});
