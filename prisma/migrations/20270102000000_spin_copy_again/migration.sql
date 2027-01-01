-- A card won on a Daily Spin, sold back and restocked can be won again: one copy, many spins over time.
DROP INDEX IF EXISTS "CardbitSpin_copyId_key";
CREATE INDEX IF NOT EXISTS "CardbitSpin_copyId_idx" ON "CardbitSpin"("copyId");
