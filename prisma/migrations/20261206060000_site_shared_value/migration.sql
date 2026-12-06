-- Additive: shared values for all app-site copies (Klaviyo active subscriber counts for Card Broker).
CREATE TABLE IF NOT EXISTS "SiteSharedValue" (
    "key" TEXT NOT NULL,
    "value" JSONB,
    "at" TIMESTAMP(3),
    "claimedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteSharedValue_pkey" PRIMARY KEY ("key")
);
