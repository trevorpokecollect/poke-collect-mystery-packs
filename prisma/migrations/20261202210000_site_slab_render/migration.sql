-- Slab turntable videos: render queue + finished videos (additive).
CREATE TABLE "SiteSlabRender" (
    "id" TEXT NOT NULL,
    "grader" TEXT NOT NULL,
    "cert" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "front" BYTEA NOT NULL,
    "frontType" TEXT NOT NULL,
    "back" BYTEA NOT NULL,
    "backType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimedBy" TEXT,
    "claimedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "error" TEXT,
    "video" BYTEA,
    "poster" BYTEA,
    "videoSize" INTEGER,
    "renderMs" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "requestedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "doneAt" TIMESTAMP(3),
    CONSTRAINT "SiteSlabRender_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SiteSlabRender_grader_cert_key" ON "SiteSlabRender"("grader", "cert");
CREATE INDEX "SiteSlabRender_status_createdAt_idx" ON "SiteSlabRender"("status", "createdAt");

CREATE TABLE "SiteRenderWorker" (
    "id" TEXT NOT NULL,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "info" JSONB,
    CONSTRAINT "SiteRenderWorker_pkey" PRIMARY KEY ("id")
);
