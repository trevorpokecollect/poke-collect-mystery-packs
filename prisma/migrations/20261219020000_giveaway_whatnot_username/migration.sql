-- Giveaway Whatnot username (Trevor, Dec 18 2026, picked "Yes, username unlocks it"): after tapping Poke-Collect's
-- Whatnot invite, the collector types their Whatnot username to earn the +100 and unlock daily entry. One account per
-- username. A daily staff-side check samples 25 usernames and records whether each looks like a fresh account.
-- Additive only: older code ignores these columns. NULLs don't collide in the unique index (people from before).
ALTER TABLE "CardbitGiveawayPerson" ADD COLUMN "whatnotUsername" TEXT;
ALTER TABLE "CardbitGiveawayPerson" ADD COLUMN "whatnotUsernameKey" TEXT;
ALTER TABLE "CardbitGiveawayPerson" ADD COLUMN "whatnotCheck" TEXT;
ALTER TABLE "CardbitGiveawayPerson" ADD COLUMN "whatnotCheckNote" TEXT;
ALTER TABLE "CardbitGiveawayPerson" ADD COLUMN "whatnotCheckedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "CardbitGiveawayPerson_shop_whatnotUsernameKey_key" ON "CardbitGiveawayPerson"("shop", "whatnotUsernameKey");
