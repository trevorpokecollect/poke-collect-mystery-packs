-- Staff announcements in chat (Dec 9 2026)
CREATE TABLE "SiteChatAnnouncement" (
    "id" TEXT NOT NULL,
    "rooms" TEXT[],
    "body" TEXT NOT NULL,
    "linkLabel" TEXT,
    "link" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endedBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteChatAnnouncement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SiteChatAnnouncement_endedAt_startsAt_idx" ON "SiteChatAnnouncement"("endedAt", "startsAt");
