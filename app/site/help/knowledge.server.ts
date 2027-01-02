// Ask Latch knowledge: the published site pages, turned into plain text once per process.
// The bot may only answer from this text, so it stays in sync with How It Works, the FAQ, Policies
// and the Official Rules automatically (same partials the pages render).
import howItWorks from "../partials/how-it-works.html?raw";
import policies from "../partials/policies.html?raw";
import { withTaxCopy } from "../payments/sales-tax.server";
import { waitlistPage } from "../waitlist/page.server";
import { waitlistOn } from "../waitlist/waitlist.server";
import { passReady as subscriptionsReady } from "../payments/stripe-subscriptions.server";
import { withPlanCopy } from "../play/plan-brand";
import { siteFacts } from "./facts.server";
import { withPullReactCopy } from "../play/pull-react.server";
import { seasonOn, withSeasonCopy } from "../core/season.server";
import { newYearCopyOn } from "../promos/new-year-mode";
import { buildBotCopyOn } from "../promos/build-bot-mode";
import { partyPage } from "../promos/party-mode";
import { fridayAnnounced } from "../core/friday";
import { madnessAnnounced } from "../core/madness";
import { lineupStage } from "../core/lineup";
import { offerCopyOn } from "../promos/buyer-offers";
import { doubleLive } from "../promos/first-double.server";
import { levelCap } from "../../lib/cardbit-levels";
import { pastWinnersMode, withPastWinnersCopy } from "../promos/past-winners-copy";
import { mewPublic, mewWhatnotOn, withMewCopy } from "../promos/mew-mode";
import { listsLive } from "../store/pick-list";
import { withWelcomeCopy } from "../promos/welcome-pack.server";

const optional = import.meta.glob("../partials/official-rules.html", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const officialRules = optional["../partials/official-rules.html"] ?? "";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…", middot: "·", eacute: "é", trade: "™", reg: "®", copy: "©", times: "×" };

/** Readable text from page HTML: headings become "## ", list items "- ", scripts/styles/hidden bits dropped. */
export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(h[1-6])\b[^>]*>/gi, (_m, h: string) => `\n\n${"#".repeat(Math.min(Number(h[1]) + 1, 4))} `)
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<summary\b[^>]*>/gi, "\nQ: ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|section|article|li|ul|ol|tr|table|summary|details|dd|dt|header|footer|main|blockquote)>/gi, "\n")
    .replace(/<a\b[^>]*href="(mailto:[^"]+|\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, "").trim();
      const target = href.startsWith("/") ? `cardbit.com${href}` : href.replace(/^mailto:/i, "");
      return text && !text.toLowerCase().includes(target.toLowerCase()) ? `${text} (${target})` : text || target;
    })
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// The waitlist page itself is the source for Founding Collector terms; this note only adds what the bot
// must never invent.
const WAITLIST_NOTE = `- Cardbit opens Friday, December 4, 2026 at 5 PM Central (the countdown on the home page). Until then nobody can buy Cardbits or open packs.`;
// After launch (CARDBIT_WAITLIST off) the page is kept only for Founding Collector terms; the bot must not say
// Cardbit is closed.
const LAUNCHED_NOTE = `- Cardbit is open: anyone eligible can sign up, buy Cardbits and open packs now. The waitlist has closed.
- The page above is the old coming-soon page, kept only for the Founding Collector terms of people who joined before launch.`;

/**
 * How It Works ships placeholder pack prices that its script swaps for the live ones in the browser. The bot
 * reads the HTML, not the browser, so those placeholders went stale (Dec 4 2026: it quoted old prices). Drop
 * them and the calculator; live prices come from the pack list in every request (facts.server packFacts).
 */
export function withoutPlaceholderPrices(html: string): string {
  return html
    .replace(/<form\b[^>]*data-hiw-calc[\s\S]*?<\/form>/gi, " ")
    .replace(/<span class="hiw-pack-price">[\s\S]*?<span data-hiw-price>[^<]*<\/span><\/span>/gi, " ");
}

const cachedBy = new Map<string, string>(); // by seasonal theme on/off (Dec 5 2026) and New Year Countdown, Mew Giveaway and new buyer offers started or not

/** All reference text, stable byte-for-byte within a deploy (so the prompt cache hits). */
export function knowledge(): string {
  const season = seasonOn(), key = `${pastWinnersMode()}:${levelCap()}:${season}:${newYearCopyOn()}:${buildBotCopyOn()}:${!!partyPage()}:${mewPublic()}:${mewWhatnotOn()}:${offerCopyOn("two-pack")}:${offerCopyOn("round-two")}:${offerCopyOn("round-two-back")}:${offerCopyOn("tour")}:${offerCopyOn("pay-ship")}:${offerCopyOn("hour")}:${offerCopyOn("first-hour")}:${lineupStage()}:${listsLive()}:${madnessAnnounced()}:${fridayAnnounced()}:${doubleLive()?.endsAt.getTime() ?? 0}`;
  const hit = cachedBy.get(key);
  if (hit) return hit;
  const plans = subscriptionsReady();
  const parts = [
    ["HOW IT WORKS AND FAQ (cardbit.com/help)", htmlToText(withoutPlaceholderPrices(withWelcomeCopy(withTaxCopy(withPlanCopy(withSeasonCopy(withPullReactCopy(howItWorks), season), plans)))))],
    ["SITE FACTS (from the systems that run cardbit.com: rewards, leaderboard, Sparks, limits, Verified Shuffle, plans)", siteFacts(plans)],
    ["POLICIES (cardbit.com/policies)", htmlToText(withWelcomeCopy(withTaxCopy(withPlanCopy(withSeasonCopy(withPullReactCopy(policies), season), plans))))],
    ["OFFICIAL RULES (cardbit.com/official-rules)", officialRules ? htmlToText(withPastWinnersCopy(withMewCopy(officialRules))) : ""],
    waitlistOn()
      ? ["COMING-SOON WAITLIST PAGE (cardbit.com before launch)", `${htmlToText(waitlistPage())}\n\n${WAITLIST_NOTE}`]
      : ["FOUNDING COLLECTOR TERMS (old coming-soon page, closed at launch)", `${htmlToText(waitlistPage())}\n\n${LAUNCHED_NOTE}`],
  ].filter(([, text]) => text);
  const text = parts.map(([title, text]) => `<page title="${title}">\n${text}\n</page>`).join("\n\n");
  cachedBy.set(key, text);
  return text;
}
