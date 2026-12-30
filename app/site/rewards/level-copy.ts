// Levels 51 to 100 (Dec 30 2026) in How It Works, Policies and Ask Latch's knowledge. Copy between <!--levels100:start-->
// and <!--levels100:end--> shows once SITE_LEVELS_100 is on for everyone; <!--levels50:start--> to <!--levels50:end--> until then.
import { MAX_LEVEL, levelCap } from "../../lib/cardbit-levels";

export function withLevelsCopy(html: string, on = levelCap() >= MAX_LEVEL) {
  const [show, hide] = on ? ["levels100", "levels50"] : ["levels50", "levels100"];
  return html
    .replace(new RegExp(`<!--${hide}:start-->[\\s\\S]*?<!--${hide}:end-->`, "g"), "")
    .replace(new RegExp(`<!--${show}:(start|end)-->`, "g"), "");
}
