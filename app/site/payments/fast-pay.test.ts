import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { hasOffer } from "../promos/buyer-offers";
import { earlyStripeKey } from "./stripe-site.server";

const stripeEnv = { SITE_PAYMENT_PROVIDER: "stripe", SITE_STRIPE_SECRET_KEY: "sk_test_x", SITE_STRIPE_WEBHOOK_SECRET: "whsec_x", SITE_STRIPE_PUBLISHABLE_KEY: "pk_test_abc" } as unknown as NodeJS.ProcessEnv;

describe("SITE_FAST_PAY", () => {
  it("is for staff only until it is switched on", () => {
    const staff = { id: "s", email: "someone@cardbit.com" }, customer = { id: "c", email: "someone@shopper.test" };
    const who = (v?: string) => [staff, customer].map((c) => hasOffer("fast-pay", c, { SITE_FAST_PAY: v }));
    expect([who(), who("on"), who("off")]).toEqual([[true, false], [true, true], [false, false]]);
  });
  it("gives the window a key only when top-ups are paid with Stripe on our own page", () => {
    expect(earlyStripeKey(stripeEnv)).toBe("pk_test_abc");
    expect(earlyStripeKey({ ...stripeEnv, SITE_PAYMENT_PROVIDER: "coinflow" })).toBeNull();
    expect(earlyStripeKey({ ...stripeEnv, SITE_STRIPE_PUBLISHABLE_KEY: "" })).toBeNull();
    expect(earlyStripeKey({ ...stripeEnv, SITE_STRIPE_PUBLISHABLE_KEY: "pk_live_abc" })).toBeNull(); // never the other mode's key
  });
});

// The browser file with a stand-in for Stripe: what it is started with, in which order, and which wallet buttons stay.
const source = readFileSync(new URL("../../../public/site/js/cardbit-site-pay.js", import.meta.url), "utf8");
type Handlers = Record<string, (e?: unknown) => void>;
function browser(opts: { failWhen?: (n: number) => boolean } = {}) {
  const starts: { key: string; secret: unknown }[] = [], added: { tag: string; rel?: string; href?: string }[] = [], buttons: { n: number; on: Handlers; at: unknown }[] = [];
  const Stripe = (key: string) => ({
    initCheckoutElementsSdk: ({ clientSecret }: { clientSecret: string | Promise<string> }) => {
      const n = starts.push({ key, secret: null });
      return {
        loadActions: async () => { starts[n - 1].secret = await clientSecret; return opts.failWhen?.(n) ? { type: "error", error: { message: "No." } } : { type: "success", actions: { getSession: () => ({}) } }; },
        createExpressCheckoutElement: () => {
          const b = { n, on: {} as Handlers, at: null as unknown };
          buttons.push(b);
          return { on: (e: string, f: () => void) => { b.on[e] = f; }, mount: (host: unknown) => { b.at = host; }, unmount: () => { b.at = null; }, destroy() {} };
        },
      };
    },
  });
  const window: Record<string, unknown> = {};
  const document = {
    querySelector: (sel: string) => (added.some((x) => x.tag === "link" && sel.includes(x.href!)) ? {} : null),
    createElement: (tag: string) => ({ tag, remove() {} }),
    head: { append: (x: { tag: string; onload?: () => void }) => { added.push(x); if (x.tag === "script") setTimeout(() => { window.Stripe = Stripe; x.onload?.(); }); } },
  };
  vm.runInNewContext(source, { window, document, navigator: {}, console, setTimeout });
  const host = { isConnected: true, innerHTML: "" }, root = { querySelector: (s: string) => (s === "[data-cbs-express]" ? host : { addEventListener() {} }) };
  const errors: string[] = [], wallets: string[][] = [];
  let live = true;
  const hooks = { active: () => live, isBusy: () => false, setBusy() {}, setError: (t: string) => errors.push(t), onPaid() {}, onWallets: (w: string[]) => wallets.push(w) };
  const pay = window.CardbitPay as { begin(key: string, host: unknown): void; fetchAhead(): void; sheet(root: unknown, pay: unknown, h: unknown): Promise<unknown> };
  return { pay, host, starts, added, errors, wallets, buttons, close: () => { live = false; }, open: (clientSecret: string, publishableKey = "pk_1") => pay.sheet(root, { clientSecret, publishableKey }, hooks) };
}
const tick = () => new Promise((r) => setTimeout(r, 5));
const ready = { availablePaymentMethods: { applePay: true, link: true } };

describe("cardbit-site-pay.js begin()", () => {
  it("starts Stripe and its wallet buttons before our answer, and uses them once", async () => {
    const b = browser();
    b.pay.begin("pk_1", b.host);
    await tick();
    expect([b.starts, b.buttons.map((x) => x.at === b.host)]).toEqual([[{ key: "pk_1", secret: null }], [true]]);
    expect(await b.open("cs_a")).toBeTruthy();
    b.buttons[0].on.ready(ready);
    expect([b.starts.length, b.starts[0].secret, b.wallets, b.buttons.length]).toEqual([1, "cs_a", [["applePay", "link"]], 1]);
    expect(await b.open("cs_b")).toBeTruthy(); // the next one without begin() starts the usual way
    expect(b.starts[1]).toEqual({ key: "pk_1", secret: "cs_b" });
    expect(b.errors).toEqual([]);
  });
  it("starts over the usual way when the early start fails, and shows an error only when that fails too", async () => {
    const once = browser({ failWhen: (n) => n === 1 });
    once.pay.begin("pk_1", once.host);
    expect(await once.open("cs_a")).toBeTruthy();
    expect([once.starts.length, once.errors, once.buttons.map((x) => x.at === once.host)]).toEqual([2, [], [false, true]]);
    once.buttons[0].on.ready(ready); // the dropped buttons say nothing
    expect(once.wallets).toEqual([]);
    const lost = browser();
    lost.pay.begin("pk_1", lost.host);
    await tick();
    lost.buttons[0].on.loaderror();
    expect(await lost.open("cs_a")).toBeTruthy();
    expect([lost.starts.map((s) => s.secret), lost.wallets]).toEqual([[null, "cs_a"], []]);
    const always = browser({ failWhen: () => true });
    always.pay.begin("pk_1", always.host);
    expect(await always.open("cs_a")).toBeNull();
    expect([always.errors, always.wallets]).toEqual([["No."], [[]]]);
  });
  it("never uses an early start made with another key, in another window, or before starting over", async () => {
    const key = browser();
    key.pay.begin("pk_old", key.host);
    expect(await key.open("cs_a")).toBeTruthy();
    expect(key.starts.at(-1)).toEqual({ key: "pk_1", secret: "cs_a" });
    const other = browser();
    other.pay.begin("pk_1", { isConnected: true, innerHTML: "" });
    expect(await other.open("cs_a")).toBeTruthy();
    expect(other.buttons.filter((x) => x.at === other.host)).toHaveLength(1);
    const twice = browser();
    twice.pay.begin("pk_1", twice.host); twice.pay.begin("pk_1", twice.host);
    expect(await twice.open("cs_a")).toBeTruthy();
    expect([twice.starts.length, twice.buttons.length]).toEqual([1, 1]);
  });
  it("takes the buttons down when the window closed meanwhile", async () => {
    const b = browser();
    b.pay.begin("pk_1", b.host);
    b.close();
    expect(await b.open("cs_a")).toBeNull();
    expect(b.buttons.map((x) => x.at)).toEqual([null]);
  });
  it("downloads Stripe's script ahead once, without running it", () => {
    const b = browser();
    b.pay.fetchAhead(); b.pay.fetchAhead();
    expect(b.added.map((x) => [x.tag, x.rel, x.href])).toEqual([["link", "preload", "https://js.stripe.com/endive/stripe.js"]]);
  });
});
