-- Render check (Dec 9 2026): worker findings + staff approval
ALTER TABLE "SiteSlabRender" ADD COLUMN "checkOk" BOOLEAN, ADD COLUMN "checkIssues" JSONB, ADD COLUMN "approvedAt" TIMESTAMP(3), ADD COLUMN "approvedBy" TEXT;
