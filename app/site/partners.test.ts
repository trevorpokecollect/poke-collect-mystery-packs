import { describe, expect, it } from "vitest";
import { partnersPage, WHATNOT_INVITE } from "./partners.server";
import { siteFooter, siteHeader } from "./pages.server";
import { readFileSync } from "node:fs";

describe("Partners page (Dec 4 2026)", () => {
  const html = partnersPage();
  it("links Poke-Collect's shop and buylist and the footer's Whatnot bonus button", () => {
    expect(html).toContain("https://poke-collect.com/?utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=partners");
    expect(html).toContain("https://poke-collect.com/apps/buylist?utm_source=cardbit");
    expect(WHATNOT_INVITE).toBe("https://whatnot.com/invite/pokecollectcards");
    expect(html.split(WHATNOT_INVITE).length - 1).toBe(2); // two page buttons; the footer button now opens the Whatnot Welcome Bonus page
    expect(siteFooter()).toContain('href="/whatnot-bonus"');
    expect(siteFooter()).toContain("+2,000 Cardbits");
    const store = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    expect(store).toContain("kind:'whatnot'");
    expect(store).toContain('href="/whatnot-bonus" aria-label="Whatnot Welcome Bonus');
  });
  it("frames Whatnot as Poke-Collect's, never Cardbit's", () => {
    expect(html).toContain("Cardbit doesn't sell or stream on Whatnot");
    expect(html).not.toMatch(/Cardbit on Whatnot|Cardbit's Whatnot/);
    expect(html).not.toContain("poke-collect.com/cdn");
  });
  it("leads with Poke-Collect's sealed shelf and never mentions Poke-Collect live shows (Dec 8 2026)", () => {
    expect(html).toContain("https://poke-collect.com/collections/pokemon-sealed-products?utm_source=cardbit");
    for (const path of ["booster-boxes", "booster-packs", "collections", "japanese-sealed-product", "pokemon-pre-order", "new-arrivals"])
      expect(html).toContain(`https://poke-collect.com/collections/${path}?utm_source=cardbit`);
    expect(html).toContain("Poke-Collect's Whatnot Marketplace");
    expect(html).not.toMatch(/Poke-Collect's (own )?live|Watch Poke-Collect Live|catch Poke-Collect/i);
    expect(html).toContain("cardbit-latch-share-cheer.webp");
  });
  it("is in the desktop header, the footer, the phone account menu and the sitemap", () => {
    expect(siteHeader()).toContain('href="/partners"');
    expect(siteHeader("partners")).toContain('href="/partners" aria-current="page"');
    expect(siteFooter()).toContain('<a href="/partners">Partners</a>');
    const store = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    expect(store).toContain('href="/partners"><span class="cb-nav-icon cb-nav-partners"');
    expect(store).toContain('<a href="/partners">Partners</a>');
    const bell = readFileSync(new URL("../../public/site/js/cardbit-site-bell.js", import.meta.url), "utf8");
    expect(bell).toContain("art('/site/img/nav/sm/partners.webp?v=r3', 'Partners'");
    // Sell Your Cards sits right above Partners near the top of the account menu (Dec 11 2026).
    expect(bell.indexOf("'Sell Your Cards'")).toBeGreaterThan(bell.indexOf("'My Account &amp; Vault'"));
    expect(bell.indexOf("'Sell Your Cards'")).toBeLessThan(bell.indexOf("'Friends &amp; Trades'"));
    expect(bell).toContain("https://poke-collect.com/apps/buylist?utm_source=cardbit&amp;utm_medium=referral&amp;utm_campaign=account-menu");
    // "Have Cards to Sell?" moved from the Card Shop to the foot of the Trade Market (Dec 30 2026).
    expect(readFileSync(new URL("../../public/site/js/cardbit-site-market.js", import.meta.url), "utf8")).toContain("utm_campaign=trade-strip");
  });
});
