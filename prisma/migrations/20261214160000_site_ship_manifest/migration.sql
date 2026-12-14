-- USPS SCAN form / pickup manifest (Trevor, Dec 14 2026). Additive only: a new table and one nullable column.
CREATE TABLE IF NOT EXISTS "SiteShipManifest" (
  "id" TEXT NOT NULL,
  "carrier" TEXT NOT NULL DEFAULT 'usps',
  "status" TEXT NOT NULL DEFAULT 'CREATING',
  "shippoManifestId" TEXT,
  "carrierAccount" TEXT,
  "shipDate" TIMESTAMP(3) NOT NULL,
  "documents" JSONB,
  "labelCount" INTEGER NOT NULL DEFAULT 0,
  "skipped" JSONB,
  "error" TEXT,
  "test" BOOLEAN NOT NULL DEFAULT false,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SiteShipManifest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SiteShipManifest_shippoManifestId_key" ON "SiteShipManifest"("shippoManifestId");
CREATE INDEX IF NOT EXISTS "SiteShipManifest_createdAt_idx" ON "SiteShipManifest"("createdAt");

ALTER TABLE "SiteShipment" ADD COLUMN IF NOT EXISTS "manifestId" TEXT;
CREATE INDEX IF NOT EXISTS "SiteShipment_manifestId_idx" ON "SiteShipment"("manifestId");
