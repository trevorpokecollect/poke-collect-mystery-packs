// The Mew ad's visitors land on /mew, not in the shop, so the page itself has to take them to their free pack once they entered.
import { describe, expect, it } from "vitest";
import { MEW_CSS, mewHtml, previewMew, type MewPage } from "./mew-page";

const hero = (extra: Partial<MewPage>) => mewHtml({ ...previewMew("claimed"), path: "/mew", card: "c.jpg", bits: "b.png", ...extra }).split('<section class="mw-hero')[1].split("</section>")[0];

describe("free pack step on the Mew page", () => {
  it("comes right after entering, as the first button, and keeps the way to more entries", () => {
    const html = hero({ freePack: "signup" });
    expect(html).toContain("You're <em>In!</em>");
    expect(html).toMatch(/Your Free Pack Is Waiting[\s\S]*Join Our Emails and Text Alerts, Then Spin\. No Purchase Needed\.[\s\S]*class="mw-btn" href="\/packs\?free-pack=1">Spin For My Free Pack<[\s\S]*href="#mw-ways">Get More Mew Entries</);
    expect(hero({ freePack: "ready" })).toMatch(/Spin for One Random Pack on Us\. No Purchase Needed\./);
  });
  it("shows only to someone who entered today and still has the pack", () => {
    for (const html of [hero({}), hero({ freePack: null }), hero({ freePack: "signup", claimed: false }), hero({ freePack: "signup", signedIn: false, claimed: false }), hero({ freePack: "signup", held: true }), hero({ freePack: "signup", phase: "closed" }), hero({ freePack: "signup", won: "pending" })])
      expect(html).not.toMatch(/free-pack|Free Pack|You're <em>In/);
    expect(hero({})).toContain("✓ Claimed Today. Back at Midnight CT");
  });
  it("tells signed-out visitors that new people also get a free pack, above the sign-in button", () => {
    const guest = { signedIn: false, claimed: false, needsDetails: true };
    expect(hero({ ...guest, guestPack: true })).toMatch(/^ new"[\s\S]*New Here\? Get a Free Pack Too<\/b> When You Join Our Emails and Texts<[\s\S]*Sign In to Enter Free</);
    for (const html of [hero(guest), hero({ guestPack: true }), hero({ ...guest, guestPack: true, phase: "closed" })]) expect(html).not.toMatch(/New Here|^ new"/);
  });
  it("shrinks the whole scene on phones instead of cropping it", () => {
    expect(MEW_CSS).toMatch(/\.mw-scene\{position:relative;[^}]*max-width:var\(--s\);[^}]*aspect-ratio:1/);
  });
});
