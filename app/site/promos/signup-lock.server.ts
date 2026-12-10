// Signup Lock (Trevor, Dec 6 2026): how many sign-up Cardbits are waiting for this account's first top-up, for the
// slim "First Top-Up" banner and the Buy window. Founding Collectors: the rest of their 1,000 (foundingView). Everyone
// else: the Welcome Rewards (200 email, 300 texts) they joined but haven't been paid while the lock is on.
import type { PrismaClient } from "@prisma/client";
import { foundingView } from "../waitlist/waitlist.server";
import { signupLockOn, smsPaysOnConfirm, WELCOME, welcomeOn } from "./promos.server";

export async function signupLockedBits(db: PrismaClient, customer: { id: string; email: string }) {
  const founding = await foundingView(db, customer);
  if (founding) return founding.locked;
  if (!welcomeOn() || !signupLockOn()) return 0;
  const [m, paid] = await Promise.all([
    db.siteMarketing.findUnique({ where: { customerId: customer.id }, select: { emailOptInAt: true, smsPhone: true, smsRequestedAt: true, smsConfirmedAt: true } }),
    db.siteLedger.findMany({ where: { idempotencyKey: { in: [`welcome:email:${customer.id}`, `welcome:sms:${customer.id}`] } }, select: { idempotencyKey: true } }),
  ]);
  const has = (c: "email" | "sms") => paid.some((p) => p.idempotencyKey === `welcome:${c}:${customer.id}`);
  return (m?.emailOptInAt && !has("email") ? WELCOME.email : 0) + (m?.smsPhone && m.smsRequestedAt && (!smsPaysOnConfirm() || m.smsConfirmedAt) && !has("sms") ? WELCOME.sms : 0);
}
