// Past Winners in the Daily Giveaway window (giveaway-winners.server.ts): its switch, and the page copy that follows it.
// SITE_GIVEAWAY_WINNERS: staff (default) = staff and company accounts only; on = everyone; off = nobody.
export function pastWinnersMode(env: Record<string, string | undefined> = process.env): "off" | "staff" | "on" {
  const v = String(env.SITE_GIVEAWAY_WINNERS ?? "").trim().toLowerCase();
  return v === "off" || v === "on" ? v : "staff";
}
/** How It Works and Official Rules copy between <!--winners:start--> and <!--winners:end--> shows once everyone has it;
 *  <!--winnersoff:start--> blocks are the wording until then. */
export function withPastWinnersCopy(html: string, on = pastWinnersMode() === "on") {
  const [hide, show] = on ? ["winnersoff", "winners"] : ["winners", "winnersoff"];
  return html.replace(new RegExp(`<!--${hide}:start-->[\\s\\S]*?<!--${hide}:end-->`, "g"), "").replace(new RegExp(`<!--${show}:(?:start|end)-->`, "g"), "");
}
