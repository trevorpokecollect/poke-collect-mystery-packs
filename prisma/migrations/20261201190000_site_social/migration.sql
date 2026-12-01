-- Usernames, friends, friend chat and card-for-card trades (Trevor, Dec 1 2026).
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "username" TEXT;
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "usernameKey" TEXT;
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "usernameAt" TIMESTAMP(3);
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "usernameLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "friendRequests" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SiteCustomer" ADD COLUMN IF NOT EXISTS "vaultPublic" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS "SiteCustomer_usernameKey_key" ON "SiteCustomer"("usernameKey");

CREATE TABLE IF NOT EXISTS "SiteUsernameChange" (
  "id" TEXT NOT NULL, "customerId" TEXT NOT NULL, "oldName" TEXT, "newName" TEXT, "oldKey" TEXT, "actor" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteUsernameChange_pkey" PRIMARY KEY ("id"));
CREATE INDEX IF NOT EXISTS "SiteUsernameChange_customerId_createdAt_idx" ON "SiteUsernameChange"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "SiteUsernameChange_oldKey_createdAt_idx" ON "SiteUsernameChange"("oldKey", "createdAt");

CREATE TABLE IF NOT EXISTS "SiteFriend" (
  "id" TEXT NOT NULL, "aId" TEXT NOT NULL, "bId" TEXT NOT NULL, "requesterId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "acceptedAt" TIMESTAMP(3),
  CONSTRAINT "SiteFriend_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "SiteFriend_aId_bId_key" ON "SiteFriend"("aId", "bId");
CREATE INDEX IF NOT EXISTS "SiteFriend_bId_status_idx" ON "SiteFriend"("bId", "status");
CREATE INDEX IF NOT EXISTS "SiteFriend_requesterId_createdAt_idx" ON "SiteFriend"("requesterId", "createdAt");

CREATE TABLE IF NOT EXISTS "SiteBlock" (
  "blockerId" TEXT NOT NULL, "blockedId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteBlock_pkey" PRIMARY KEY ("blockerId", "blockedId"));
CREATE INDEX IF NOT EXISTS "SiteBlock_blockedId_idx" ON "SiteBlock"("blockedId");

CREATE TABLE IF NOT EXISTS "SiteDirectMessage" (
  "id" TEXT NOT NULL, "friendId" TEXT NOT NULL, "senderId" TEXT NOT NULL, "recipientId" TEXT NOT NULL, "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "readAt" TIMESTAMP(3), "deletedAt" TIMESTAMP(3), "deletedBy" TEXT,
  CONSTRAINT "SiteDirectMessage_pkey" PRIMARY KEY ("id"));
CREATE INDEX IF NOT EXISTS "SiteDirectMessage_friendId_createdAt_idx" ON "SiteDirectMessage"("friendId", "createdAt");
CREATE INDEX IF NOT EXISTS "SiteDirectMessage_recipientId_readAt_idx" ON "SiteDirectMessage"("recipientId", "readAt");
CREATE INDEX IF NOT EXISTS "SiteDirectMessage_senderId_createdAt_idx" ON "SiteDirectMessage"("senderId", "createdAt");

CREATE TABLE IF NOT EXISTS "SiteTrade" (
  "id" TEXT NOT NULL, "fromId" TEXT NOT NULL, "toId" TEXT NOT NULL, "friendId" TEXT NOT NULL,
  "fromCopyIds" TEXT[], "toCopyIds" TEXT[], "status" TEXT NOT NULL DEFAULT 'pending', "reason" TEXT, "requestKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL, "decidedAt" TIMESTAMP(3),
  CONSTRAINT "SiteTrade_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "SiteTrade_requestKey_key" ON "SiteTrade"("requestKey");
CREATE INDEX IF NOT EXISTS "SiteTrade_toId_status_idx" ON "SiteTrade"("toId", "status");
CREATE INDEX IF NOT EXISTS "SiteTrade_fromId_status_idx" ON "SiteTrade"("fromId", "status");
CREATE INDEX IF NOT EXISTS "SiteTrade_status_expiresAt_idx" ON "SiteTrade"("status", "expiresAt");
