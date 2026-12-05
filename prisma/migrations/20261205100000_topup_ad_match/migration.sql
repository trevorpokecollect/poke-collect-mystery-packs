-- Meta Conversions API (Dec 5 2026): ad cookie IDs saved at checkout, only when the buyer accepted ad cookies (no GPC).
ALTER TABLE "SiteTopup" ADD COLUMN "adMatch" JSONB;
