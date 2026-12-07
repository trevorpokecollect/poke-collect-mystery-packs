// POST /checkout/cardbits/step: the Buy Cardbits window reports a step (wallets offered, card form, Pay tapped, error, closed)
// for the shopper's own pending top-up. Sent with navigator.sendBeacon, so it always answers 204 and never blocks the window.
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer } from "../site/core/auth.server";
import { recordCheckoutStep } from "../site/payments/checkout-steps.server";

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function loader() {
  return new Response("Not found", { status: 404 });
}

export async function action({ request }: ActionFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const customer = await currentCustomer(db, request).catch(() => null);
  if (!customer) return done();
  let fd: FormData;
  try { fd = await request.formData(); } catch { return done(); }
  try {
    await recordCheckoutStep(db, customer.id, String(fd.get("topup") || ""), String(fd.get("step") || ""), String(fd.get("detail") || ""));
  } catch (e) {
    console.warn("[checkout-step] not saved", (e as Error).message);
  }
  return done();
}
