import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emailKeyOf, isDisposable, FOUNDING, FOUNDING_TOTAL } from "./waitlist.server";
import { gateApi, gateCheckout, gatePage, gatePass, previewRedirect, PREVIEW_COOKIE } from "./gate.server";
import { waitlistPage } from "./page.server";

const KEY = "preview-key-0123456789";
const on = { CARDBIT_WAITLIST: "on", CARDBIT_PREVIEW_KEY: KEY } as NodeJS.ProcessEnv;

describe("waitlist emails", () => {
  it("normalizes Gmail dots and +tags for the duplicate check", () => {
    expect(emailKeyOf("Ash.Ketchum+cards@GMAIL.com")?.key).toBe("ashketchum@gmail.com");
    expect(emailKeyOf("a.sh@googlemail.com")?.key).toBe("ash@gmail.com");
    expect(emailKeyOf("misty+1@outlook.com")?.key).toBe("misty@outlook.com");
    expect(emailKeyOf("brock.s@outlook.com")?.key).toBe("brock.s@outlook.com"); // dots matter outside Gmail
  });
  it("refuses bad and throwaway addresses", () => {
    expect(emailKeyOf("nope")).toBeNull();
    expect(emailKeyOf("+@gmail.com")).toBeNull();
    expect(isDisposable("mailinator.com")).toBe(true);
    expect(isDisposable("sub.yopmail.com")).toBe(true);
    expect(isDisposable("gmail.com")).toBe(false);
  });
  it("bonus is 1,000 Cardbits: 400 email + 600 text", () => {
    expect(FOUNDING).toEqual({ email: 400, sms: 600 });
    expect(FOUNDING_TOTAL).toBe(1000);
  });
});

describe("coming-soon gate", () => {
  const req = (path: string, cookie?: string) => new Request("https://cardbit.com" + path, { headers: cookie ? { cookie } : {} });

  it("is open when CARDBIT_WAITLIST is off", () => {
    expect(gatePass(req("/packs"), {} as NodeJS.ProcessEnv)).toBe(true);
  });
  it("blocks the public and lets the preview cookie through", () => {
    expect(gatePass(req("/packs"), on)).toBe(false);
    const set = previewRedirect(req("/?preview=" + KEY + "&utm_source=x"), on)!;
    expect(set.status).toBe(302);
    expect(set.headers.get("Location")).toBe("/?utm_source=x");
    const cookie = set.headers.get("Set-Cookie")!;
    expect(cookie).toContain(PREVIEW_COOKIE + "=");
    expect(cookie).toContain("HttpOnly");
    expect(gatePass(req("/packs", cookie.split(";")[0]), on)).toBe(true);
    expect(gatePass(req("/packs", PREVIEW_COOKIE + "=forged"), on)).toBe(false);
  });
  it("a wrong key sets nothing; preview=off clears", () => {
    const bad = previewRedirect(req("/?preview=guess"), on)!;
    expect(bad.headers.get("Set-Cookie")).toBeNull();
    expect(previewRedirect(req("/?preview=off"), on)!.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });
  it("a short key never opens the site", () => {
    const weak = { CARDBIT_WAITLIST: "on", CARDBIT_PREVIEW_KEY: "short" } as NodeJS.ProcessEnv;
    expect(previewRedirect(req("/?preview=short"), weak)!.headers.get("Set-Cookie")).toBeNull();
  });
  it("pages redirect home and APIs refuse while gated", async () => {
    const before = process.env.CARDBIT_WAITLIST;
    process.env.CARDBIT_WAITLIST = "on";
    try {
      expect(gatePage(req("/packs"))!.headers.get("Location")).toBe("/");
      const api = gateApi(req("/api/store/state"))!;
      expect(api.status).toBe(403);
      expect((await api.json()).code).toBe("waitlist");
    } finally {
      if (before === undefined) delete process.env.CARDBIT_WAITLIST;
      else process.env.CARDBIT_WAITLIST = before;
    }
  });
});

describe("early top-ups gate", () => {
  const req = (path: string) => new Request("https://cardbit.com" + path);
  it("Buy Cardbits stays closed while gated unless CARDBIT_EARLY_TOPUP=on", async () => {
    expect(gateCheckout(req("/checkout/cardbits"), "page", on)!.headers.get("Location")).toBe("/");
    expect(gateCheckout(req("/checkout/cardbits"), "api", on)!.status).toBe(403);
    const early = { ...on, CARDBIT_EARLY_TOPUP: "on" } as NodeJS.ProcessEnv;
    expect(gateCheckout(req("/checkout/cardbits"), "page", early)).toBeNull();
    expect(gateCheckout(req("/checkout/cardbits"), "api", early)).toBeNull();
    // the rest of the site is still gated
    expect(gatePass(req("/packs"), early)).toBe(false);
  });
  it("is open for everyone once the site is live", () => {
    expect(gateCheckout(req("/checkout/cardbits"), "api", {} as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe("waitlist page", () => {
  const html = waitlistPage({ SITE_ORIGIN: "https://cardbit.com" } as NodeJS.ProcessEnv);
  if (process.env.WL_RENDER) writeFileSync(process.env.WL_RENDER, html);

  it("has the offer, both consents and policy links", () => {
    expect(html).toContain("1,000");
    expect(html).toContain("Founding Collector");
    expect(html).toContain('name="emailConsent"');
    expect(html).toContain("Recurring Automated Marketing Texts");
    expect(html).toContain('href="/policies#sms-terms"');
    expect(html).toContain('href="/official-rules"');
    expect(html).toContain("Hosted by Poke-Collect.");
    expect(html).toContain("Launching Friday");
  });
  it("counts down to Fri Dec 4 2026, 5 PM CT with an Add to Calendar file", () => {
    expect(html).toContain('data-launch="2026-12-04T23:00:00.000Z"');
    expect(html).toContain("Opening Friday, December 4 at 5 PM CT");
    expect(html).toContain('download="cardbit-launch.ics"');
    expect(html).toContain("data-wl-fireworks");
  });
  it("falls back to Launching Soon with no countdown when the launch time is unset or invalid", () => {
    const other = waitlistPage({ SITE_ORIGIN: "https://cardbit.com", CARDBIT_LAUNCH_AT: "nope" } as NodeJS.ProcessEnv);
    expect(other).toContain("Launching Soon");
    expect(other).not.toContain("data-wl-countdown");
  });
  it("offers Top Up Early only when early top-ups are on", () => {
    expect(html).not.toContain('href="/early"');
    expect(html).toContain("Unlocks with your first top-up after launch.");
    const early = waitlistPage({ SITE_ORIGIN: "https://cardbit.com", CARDBIT_WAITLIST: "on", CARDBIT_EARLY_TOPUP: "on" } as NodeJS.ProcessEnv);
    expect(early).toContain('href="/early"');
    expect(early).toContain("Top Up Early");
    expect(early).toContain("rip the second packs open on Friday, December 4 at 5 PM CT");
    expect(early).toContain("Unlocks with your first top-up.</small>");
  });
  it("shows no dollar values or tiers", () => {
    const text = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
    expect(text).not.toMatch(/\$(?!1\.00)\d/); // only the 100 Cardbits = $1.00 rate
    expect(text).not.toMatch(/Common|Uncommon|Rare Tier|Legendary|Epic/);
  });
  it("is indexable with a canonical home link", () => {
    expect(html).toContain('<link rel="canonical" href="https://cardbit.com/">');
  });
});

describe("links page (Instagram bio)", () => {
  it("is served even in coming-soon mode, with every link and the consent-gated pixels", async () => {
    const prev = { ...process.env };
    Object.assign(process.env, on, { CARDBIT_SITE: "on" });
    try {
      const { loader } = await import("../../routes/$");
      const res = (await loader({ request: new Request("https://cardbit.com/links"), params: { "*": "links" } } as never)) as Response;
      expect(res.status).toBe(200);
      const html = await res.text();
      for (const s of ["Join the Waitlist", "https://discord.gg/F9Z6jbgj4Y", "instagram.com/cardbitshop", "facebook.com/cardbitshop", 'href="/policies"', "cardbit-site-pulse.js"])
        expect(html).toContain(s);
    } finally {
      process.env = prev;
    }
  });
});

describe("links page after launch", () => {
  it("sends people to the packs instead of the waitlist once coming-soon mode is off", async () => {
    const { linksPage } = await import("./links.server");
    const html = linksPage({ ...process.env, CARDBIT_WAITLIST: "off" });
    expect(html).toContain("Shop Packs");
    expect(html).toContain('href="/packs?utm_source=instagram');
    expect(html).not.toContain("Join the Waitlist");
    expect(html).not.toContain("at launch");
  });
  it("links the Poke-Collect shop and buylist in a new tab", async () => {
    const { linksPage } = await import("./links.server");
    const html = linksPage({ ...process.env, CARDBIT_WAITLIST: "off" });
    expect(html).toContain('href="https://poke-collect.com/?utm_source=cardbit');
    expect(html).toContain('href="https://poke-collect.com/apps/buylist?utm_source=cardbit');
    expect(html.match(/class="lk-pc[^"]*" href="https:\/\/poke-collect\.com[^"]+" target="_blank" rel="noopener"/g)?.length).toBe(2);
  });
});

describe("Card Broker waitlist endpoint", () => {
  it("refuses requests without the pairing secret", async () => {
    const { action } = await import("../../routes/internal.site-waitlist");
    const res = await action({ request: new Request("https://cardbit.com/internal/site-waitlist", { method: "POST", body: '{"op":"list"}' }) } as never);
    expect(res.status).toBe(403);
  });
});

describe("waitlist source label", () => {
  it("prefers UTMs, then ad click IDs, then the referring site", async () => {
    const { sourceLabel } = await import("./waitlist.server");
    expect(sourceLabel({ utm_source: "meta", utm_medium: "paid_social", utm_campaign: "waitlist", fbclid: "x" })).toBe("meta / paid_social / waitlist");
    expect(sourceLabel({ utm_source: "meta", utm_medium: "paid_social", utm_campaign: "waitlist_signups", utm_content: "W1 - 1,000 Free Cardbits" })).toBe(
      "meta / paid_social / waitlist_signups / W1 - 1,000 Free Cardbits",
    );
    expect(sourceLabel({ fbclid: "x" })).toBe("meta (click id)");
    expect(sourceLabel({ gclid: "x" })).toBe("google ads (click id)");
    expect(sourceLabel({ ttclid: "x" })).toBe("tiktok (click id)");
    expect(sourceLabel({ referrer: "android-app://com.google.android.gm/" })).toBe("gmail");
    expect(sourceLabel({ referrer: "https://www.google.com/" })).toBe("google.com");
    expect(sourceLabel({})).toBeNull();
  });
});
