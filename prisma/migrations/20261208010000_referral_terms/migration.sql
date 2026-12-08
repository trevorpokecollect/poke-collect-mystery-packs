-- Referral terms (Dec 7 2026): referrals claimed before this change keep the Nov 30 rules (terms 1).
ALTER TABLE "SiteReferral" ADD COLUMN "terms" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "SiteReferral" ALTER COLUMN "terms" SET DEFAULT 2;
