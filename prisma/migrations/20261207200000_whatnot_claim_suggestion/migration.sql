-- Whatnot bonus pre-check suggestions (Dec 6 2026). Additive, nullable.
ALTER TABLE "SiteWhatnotClaim" ADD COLUMN "suggestion" TEXT;
ALTER TABLE "SiteWhatnotClaim" ADD COLUMN "suggestionReason" TEXT;
ALTER TABLE "SiteWhatnotClaim" ADD COLUMN "suggestionNotes" TEXT;
ALTER TABLE "SiteWhatnotClaim" ADD COLUMN "suggestedBy" TEXT;
ALTER TABLE "SiteWhatnotClaim" ADD COLUMN "suggestedAt" TIMESTAMP(3);
