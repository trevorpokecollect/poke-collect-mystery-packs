// Confirmed phone for Daily Spins (Dec 3 2026): the on/off switch and the page copy blocks, kept dependency-free
// so page renderers can import it. The verification code lives in phone-verify.server.ts.
export const spinPhoneOn = (env: NodeJS.ProcessEnv = process.env) => env.CARDBIT_SPIN_PHONE === "on";

const PHONE_BLOCK = /<!--phone:start-->[\s\S]*?<!--phone:end-->/g;
/** How It Works, Policies and Official Rules carry the phone rule only while the requirement is on. */
export function withSpinPhoneCopy(html: string, on = spinPhoneOn()) {
  return on ? html.replace(/<!--phone:(start|end)-->/g, "") : html.replace(PHONE_BLOCK, "");
}
