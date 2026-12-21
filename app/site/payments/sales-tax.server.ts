// Sales tax on Cardbits top-ups (Trevor, Dec 4 2026: "tax collection for Alabama, on top ups only").
//
// - Only states listed in SITE_TAX_STATES (e.g. "AL") are taxed, and only on top-ups. Packs, singles, Sparks,
//   sell-backs, Pack Pass and shipping are never taxed here. Unset = no tax anywhere (the switch).
// - Stripe Tax works out the rate (state 4% + county + city) from the buyer's billing address, through Checkout's
//   automatic_tax. Stripe only charges tax where the account has a registration, so the Alabama registration must
//   also be added in Stripe (Settings > Tax > Registrations).
// - Separately stated USPS/carrier shipping is not taxable in Alabama (Ala. Admin. Code r. 810-6-1-.178), so shipping
//   is left out on purpose.
// - Tax is charged on top of the package price. SiteTopup.cents stays the pre-tax price (Cardbits, revenue, nexus and
//   refunds of Cardbits all key off it); the tax itself is in SiteTopup.taxCents and never becomes Cardbits.
// - Coinflow top-ups are not taxed (Coinflow has no tax engine wired); taxed states use Stripe.

type Env = NodeJS.ProcessEnv;

/** Stripe product tax code for a taxed top-up. General tangible goods by default, so Stripe applies the state's
 *  ordinary sales tax (Cardbits buy physical cards). Overridable while the tax adviser reviews the treatment. */
export const topupTaxCode = (env: Env = process.env) => (env.SITE_TAX_CODE_TOPUP || "").trim() || "txcd_99999999";

/** States where top-ups are taxed (SITE_TAX_STATES, comma separated two-letter codes). */
export function taxStates(env: Env = process.env): string[] {
  return (env.SITE_TAX_STATES || "")
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s));
}

export const taxesTopup = (state: string | null | undefined, env: Env = process.env) =>
  Boolean(state) && taxStates(env).includes(String(state).toUpperCase());

/** ZIP prefixes per taxed state, so a taxed state can't be paired with another state's ZIP (Stripe would then
 *  look up the wrong place). Alabama ZIPs run 35004–36925. */
const ZIP_RANGES: Record<string, [number, number]> = { AL: [350, 369] };

export function zipMatchesState(state: string, zip: string) {
  const r = ZIP_RANGES[state.toUpperCase()];
  if (!r) return true;
  const p = Number(String(zip).slice(0, 3));
  return /^\d{5}$/.test(zip) && p >= r[0] && p <= r[1];
}

export const STATE_NAMES: Record<string, string> = { AL: "Alabama" };
/** Stripe Tax couldn't place the billing ZIP: it passes our Alabama range check but isn't a real ZIP code (a typo such
 *  as 36338 for 36330, Dec 21 2026). The shopper can fix it, so it's asked for again instead of "checkout unavailable". */
export function isUnknownTaxZip(e: unknown) {
  const err = e as { code?: unknown; message?: unknown } | null;
  return err?.code === "customer_tax_location_invalid" || /automatic tax calculation.*requires a valid address on the customer/i.test(String(err?.message ?? ""));
}
export const unknownZipMessage = (state: string) => `We Couldn't Find That ZIP Code. Check Your ${STATE_NAMES[state.toUpperCase()] ?? state} Billing ZIP Code and Enter It Again.`;

export const taxLabel = (state: string | null | undefined) => `${STATE_NAMES[String(state || "").toUpperCase()] ?? String(state || "")} Sales Tax`.trim();

/** Pages (Policies, How It Works) carry both versions of their tax copy:
 *  <!--tax:on-->shown while top-ups are taxed<!--tax:off-->shown otherwise<!--tax:end--> */
export function withTaxCopy(html: string, env: Env = process.env) {
  const on = taxStates(env).length > 0;
  return html.replace(/<!--tax:on-->([\s\S]*?)<!--tax:off-->([\s\S]*?)<!--tax:end-->/g, (_m, a: string, b: string) => (on ? a : b));
}
