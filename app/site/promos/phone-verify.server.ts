// Confirmed phone for Daily Spins (Trevor, Dec 3 2026).
//
// Daily Spins award real cards, so a spin needs a US mobile number confirmed with a one-time code. Codes go out
// through Twilio Verify, which sends from Twilio's own carrier-approved senders, so it works before Cardbit's
// Klaviyo text line is approved and is kept separate from marketing texts (confirming a number never signs anyone
// up for text alerts). Before a code is sent, Twilio Lookup checks the line type: only real mobile lines are
// accepted (VoIP apps such as Google Voice or TextNow, landlines and toll-free numbers are refused). One Cardbit
// account per number, kept even if the account closes, so a number can't be recycled for a second account.
//
// Env (app-site): CARDBIT_SPIN_PHONE=on turns the requirement on. TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
// TWILIO_VERIFY_SERVICE_SID send the codes. CARDBIT_PHONE_LINE_TYPES (default "mobile") lists accepted line types.
// Staff (SITE_STAFF_EMAILS) are exempt so they can test. The Mail-In method never needs a phone.
import type { PrismaClient, SiteCustomer } from "@prisma/client";
import { usPhone } from "./promos.server";
import { staffEmails } from "../shipping/staff.server";
import { spinPhoneOn } from "./spin-phone-copy";
export { spinPhoneOn };

export const PHONE_REQUIRED = {
  code: "PHONE_REQUIRED",
  error: "Confirm Your Mobile Number to Use Daily Spins.",
} as const;

export class PhoneError extends Error {
  constructor(message: string, readonly status = 409, readonly code?: string) {
    super(message);
  }
}

type Env = NodeJS.ProcessEnv;
type Fetch = typeof fetch;
const DAY = 24 * 3600 * 1000;
/** Codes sent per account, per number and per IP address in 24 hours; wrong codes per account per hour. */
export const PHONE_LIMITS = { perCustomer: 5, perPhone: 3, perIp: 10, wrongPerHour: 8 } as const;


export const twilioReady = (env: Env = process.env) =>
  Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_VERIFY_SERVICE_SID);

const isStaff = (c: Pick<SiteCustomer, "email">, env: Env) => staffEmails(env).has(c.email.trim().toLowerCase());

/** True when this customer must confirm a phone before spinning (requirement on, not staff, not yet confirmed). */
export function needsPhone(c: Pick<SiteCustomer, "email" | "phoneVerifiedAt">, env: Env = process.env) {
  return spinPhoneOn(env) && !c.phoneVerifiedAt && !isStaff(c, env);
}

/** For the Rewards page: whether the requirement applies and the confirmed number's last four digits. */
export function phoneView(c: Pick<SiteCustomer, "email" | "phone" | "phoneVerifiedAt">, env: Env = process.env) {
  return {
    required: spinPhoneOn(env) && !isStaff(c, env),
    verified: !!c.phoneVerifiedAt,
    last4: c.phoneVerifiedAt && c.phone ? c.phone.slice(-4) : null,
  };
}

const allowedTypes = (env: Env) =>
  new Set((env.CARDBIT_PHONE_LINE_TYPES || "mobile").split(",").map((t) => t.trim()).filter(Boolean));

function auth(env: Env) {
  return "Basic " + Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64");
}

async function twilio(env: Env, f: Fetch, url: string, form?: Record<string, string>) {
  const res = await f(url, {
    method: form ? "POST" : "GET",
    headers: { Authorization: auth(env), ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { ok: res.ok, status: res.status, data };
}

/** Twilio Lookup line type: "mobile", "nonFixedVoip", "fixedVoip", "landline", "tollFree", ... or null if unknown. */
export async function lineType(phone: string, env: Env = process.env, f: Fetch = fetch) {
  const r = await twilio(env, f, `https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(phone)}?Fields=line_type_intelligence`);
  if (!r.ok) throw new PhoneError("We Couldn't Check That Number Right Now. Please Try Again in a Minute.", 503);
  const lti = r.data.line_type_intelligence ?? {};
  return { valid: r.data.valid !== false, type: (lti.type as string | null) ?? null, carrier: (lti.carrier_name as string | null) ?? null };
}

const since = (ms: number, now: Date) => ({ gte: new Date(now.getTime() - ms) });

type Ctx = { ip?: string | null; now?: Date; env?: Env; fetch?: Fetch };

/** Step 1: check the number and text a code. Nothing is saved on the account until the code is confirmed. */
export async function startPhoneCheck(db: PrismaClient, customer: SiteCustomer, input: unknown, ctx: Ctx = {}) {
  const env = ctx.env ?? process.env;
  const now = ctx.now ?? new Date();
  const f = ctx.fetch ?? fetch;
  if (customer.phoneVerifiedAt) throw new PhoneError("Your Mobile Number Is Already Confirmed.");
  if (!twilioReady(env)) throw new PhoneError("Phone Confirmation Is Briefly Unavailable. Please Try Again Later.", 503);
  const phone = usPhone(input);
  if (!phone) throw new PhoneError("Enter a 10-Digit US Mobile Number.", 400);
  const owner = await db.siteCustomer.findUnique({ where: { phone }, select: { id: true } });
  if (owner && owner.id !== customer.id) throw new PhoneError("That Number Is Already Linked to Another Cardbit Account. Each Number Can Be Used on One Account.");

  const [mine, theirs, fromIp] = await Promise.all([
    db.sitePhoneCheck.count({ where: { customerId: customer.id, status: "sent", createdAt: since(DAY, now) } }),
    db.sitePhoneCheck.count({ where: { phone, status: "sent", createdAt: since(DAY, now) } }),
    ctx.ip ? db.sitePhoneCheck.count({ where: { ip: ctx.ip, status: "sent", createdAt: since(DAY, now) } }) : 0,
  ]);
  if (mine >= PHONE_LIMITS.perCustomer || theirs >= PHONE_LIMITS.perPhone || fromIp >= PHONE_LIMITS.perIp)
    throw new PhoneError("Too Many Codes Requested. Please Try Again Tomorrow.", 429);

  const line = await lineType(phone, env, f);
  const log = (status: string, reason?: string) =>
    db.sitePhoneCheck.create({ data: { customerId: customer.id, phone, status, lineType: line.type, carrier: line.carrier, reason, ip: ctx.ip ?? null } });
  if (!line.valid || !line.type || !allowedTypes(env).has(line.type)) {
    await log("refused", line.type ?? "unknown");
    throw new PhoneError(
      line.type === "nonFixedVoip" || line.type === "fixedVoip"
        ? "Internet Phone Numbers (Like Google Voice or TextNow) Can't Be Used. Enter Your Mobile Carrier Number."
        : "Enter a US Mobile Number That Can Get Texts. Landlines, Toll-Free and Internet Numbers Can't Be Used.",
      400,
      "PHONE_LINE_TYPE",
    );
  }
  const sent = await twilio(env, f, `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/Verifications`, { To: phone, Channel: "sms" });
  if (!sent.ok) {
    if (sent.data.code === 60203) throw new PhoneError("Too Many Codes Requested for That Number. Please Try Again Later.", 429);
    console.warn("[site-phone] verify send failed", sent.status, sent.data.code);
    throw new PhoneError("We Couldn't Text That Number. Check It and Try Again.", 502);
  }
  await log("sent");
  return { sent: true, last4: phone.slice(-4) };
}

/** Step 2: confirm the code. On approval the number is saved on the account (one account per number). */
export async function confirmPhoneCode(db: PrismaClient, customer: SiteCustomer, input: unknown, codeInput: unknown, ctx: Ctx = {}) {
  const env = ctx.env ?? process.env;
  const now = ctx.now ?? new Date();
  const f = ctx.fetch ?? fetch;
  if (customer.phoneVerifiedAt) return { verified: true, last4: customer.phone?.slice(-4) ?? null };
  if (!twilioReady(env)) throw new PhoneError("Phone Confirmation Is Briefly Unavailable. Please Try Again Later.", 503);
  const phone = usPhone(input);
  const code = String(codeInput ?? "").replace(/\D/g, "");
  if (!phone) throw new PhoneError("Enter a 10-Digit US Mobile Number.", 400);
  if (!/^\d{4,10}$/.test(code)) throw new PhoneError("Enter the Code From the Text.", 400);
  // The code must be for a number this account just requested (not one someone else's account is confirming).
  const asked = await db.sitePhoneCheck.findFirst({ where: { customerId: customer.id, phone, status: "sent", createdAt: since(DAY, now) } });
  if (!asked) throw new PhoneError("Request a New Code for That Number.", 400);
  const wrong = await db.sitePhoneCheck.count({ where: { customerId: customer.id, status: "wrong-code", createdAt: since(3600 * 1000, now) } });
  if (wrong >= PHONE_LIMITS.wrongPerHour) throw new PhoneError("Too Many Wrong Codes. Please Try Again in an Hour.", 429);

  const r = await twilio(env, f, `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/VerificationCheck`, { To: phone, Code: code });
  // 404 = the code expired (10 minutes) or was already used; 429 = too many checks on that code.
  if (r.status === 404 || r.status === 429) throw new PhoneError("That Code Expired. Request a New One.", 400);
  if (!r.ok) throw new PhoneError("We Couldn't Check the Code Right Now. Please Try Again.", 502);
  if (r.data.status !== "approved") {
    await db.sitePhoneCheck.create({ data: { customerId: customer.id, phone, status: "wrong-code", ip: ctx.ip ?? null } });
    throw new PhoneError("That Code Isn't Right. Check the Text and Try Again.", 400);
  }
  try {
    await db.siteCustomer.update({ where: { id: customer.id }, data: { phone, phoneVerifiedAt: now } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002")
      throw new PhoneError("That Number Is Already Linked to Another Cardbit Account. Each Number Can Be Used on One Account.");
    throw e;
  }
  await db.sitePhoneCheck.create({ data: { customerId: customer.id, phone, status: "approved", ip: ctx.ip ?? null } });
  return { verified: true, last4: phone.slice(-4) };
}

