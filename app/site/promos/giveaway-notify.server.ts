// Settle due cardbit.com Daily Giveaway drawings, then email their winners (outside the settle transaction).
import type { PrismaClient } from "@prisma/client";
import { mailerFromEnv } from "../email/mailer.server";
import { sendEmail } from "../email/outbox.server";
import { settleDueSiteRounds } from "./promos.server";
import { notifySiteWinners } from "./giveaway-prizes.server";
import { notifyMegaWinners, settleMega } from "./holiday.server";

export async function settleAndNotify(db: PrismaClient, env: NodeJS.ProcessEnv = process.env) {
  const closed = await settleDueSiteRounds(db);
  // The Christmas Eve Mega drawing runs on time here too (any page load polls this), not only when /holiday is opened.
  await settleMega(db).catch((e) => console.error("[holiday] mega settle", e instanceof Error ? e.message : e));
  const mailer = mailerFromEnv(env);
  await notifyMegaWinners(db, (to, data, key) => sendEmail({ db, mailer, env }, "giveaway_won", to, data, key)).catch((e) => {
    console.error("[holiday] mega winner email will retry", e instanceof Error ? e.message : e);
  });
  await notifySiteWinners(db, (to, data, key) => sendEmail({ db, mailer, env }, "giveaway_won", to, data, key)).catch((e) => {
    console.error("[giveaway] winner email will retry", e instanceof Error ? e.message : e);
  });
  return closed;
}
