-- Email Tasks: support inbox AI proposes a task, staff approve it in Card Broker (additive).
CREATE TABLE IF NOT EXISTS "SiteEmailTask" (
    "id" TEXT NOT NULL,
    "gmailThreadId" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromEmail" TEXT NOT NULL,
    "senderVerified" BOOLEAN NOT NULL DEFAULT false,
    "verifyNote" TEXT,
    "subject" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "aiReason" TEXT NOT NULL,
    "doneReply" TEXT NOT NULL,
    "customerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "result" JSONB,
    "error" TEXT,
    "actor" TEXT,
    "decidedAt" TIMESTAMP(3),
    "reportedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SiteEmailTask_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SiteEmailTask_gmailMessageId_kind_key" ON "SiteEmailTask"("gmailMessageId", "kind");
CREATE INDEX IF NOT EXISTS "SiteEmailTask_status_createdAt_idx" ON "SiteEmailTask"("status", "createdAt");
