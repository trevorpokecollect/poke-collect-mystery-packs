-- Dec 3 2026 (Trevor): Daily Spins need a confirmed phone. Additive only.
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "phone" TEXT;
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "phoneVerifiedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "SiteCustomer_phone_key" ON "SiteCustomer"("phone");

CREATE TABLE IF NOT EXISTS "SitePhoneCheck" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "lineType" TEXT,
    "carrier" TEXT,
    "reason" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SitePhoneCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SitePhoneCheck_customerId_createdAt_idx" ON "SitePhoneCheck"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "SitePhoneCheck_phone_createdAt_idx" ON "SitePhoneCheck"("phone", "createdAt");
CREATE INDEX IF NOT EXISTS "SitePhoneCheck_ip_createdAt_idx" ON "SitePhoneCheck"("ip", "createdAt");
