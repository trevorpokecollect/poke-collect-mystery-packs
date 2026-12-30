import { describe, expect, it } from "vitest";
import { isPublicPath, robotsTags, robotsTxt, sitemapXml } from "./seo.server";
import { storefrontShell } from "./shell.server";

const env = { SITE_ORIGIN: "https://cardbit.com" } as NodeJS.ProcessEnv;

describe("search engines", () => {
  it("indexes public pages with a canonical link, keeps private ones noindex", () => {
    expect(robotsTags("/packs/", env)).toContain('<link rel="canonical" href="https://cardbit.com/packs">');
    expect(robotsTags("/packs", env)).toContain("index, follow");
    expect(robotsTags(null, env)).toBe('<meta name="robots" content="noindex, nofollow">');
    expect(robotsTags("/packs", { ...env, CARDBIT_SITE_INDEXING: "off" })).toContain("noindex");
    expect(isPublicPath("/shop")).toBe(true);
    expect(isPublicPath("/vault")).toBe(false);
    expect(isPublicPath("/account/settings")).toBe(false);
    expect(storefrontShell({ indexPath: "/" })).toContain("index, follow");
    expect(storefrontShell()).toContain("noindex, nofollow");
    const shell = storefrontShell({ title: "Mystery Pack · cardbit", indexPath: "/packs/mystery/", seo: '<div class="cb-seo"><h1>Mystery Pack</h1></div>' });
    expect(shell).toContain('data-cb-boot><div class="cb-seo"><h1>Mystery Pack</h1></div></div>');
    expect(shell).toContain('window.cardbitSeoTitle = {"p":"/packs/mystery","t":"Mystery Pack · cardbit"}');
    expect(storefrontShell()).toContain("window.cardbitSeoTitle = null");
  });
  it("robots.txt blocks other hosts and lists the sitemap on cardbit.com", () => {
    expect(robotsTxt("app-site-site.up.railway.app", env)).toBe("User-agent: *\nDisallow: /\n");
    const txt = robotsTxt("cardbit.com", env);
    expect(txt).toContain("Disallow: /account");
    expect(txt).toContain("Sitemap: https://cardbit.com/sitemap.xml");
    expect(sitemapXml(env, "2026-11-25")).toContain("<loc>https://cardbit.com/trade</loc><lastmod>2026-11-25</lastmod>");
    // Public pages build from these GETs; Google must be allowed to fetch them (Dec 11 2026).
    expect(txt).toContain("Allow: /api/store/state");
    expect(sitemapXml(env, "2026-12-11", ["/packs/mystery", "/trade"]).match(/\/trade</g)).toHaveLength(1);
    expect(sitemapXml(env, "2026-12-11", ["/packs/mystery"])).toContain("<loc>https://cardbit.com/packs/mystery</loc>");
    expect(sitemapXml(env)).toContain("<loc>https://cardbit.com/pass</loc>");
  });
});
