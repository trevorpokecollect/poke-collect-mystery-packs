-- Emotes become reactions (Trevor, Dec 1 2026). Characters are idle by default.
ALTER TABLE "SiteChatMessage" ADD COLUMN "emote" TEXT;

CREATE TABLE "SiteChatReaction" (
    "messageId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "emote" TEXT NOT NULL,
    "art" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteChatReaction_pkey" PRIMARY KEY ("messageId","customerId")
);
CREATE INDEX "SiteChatReaction_customerId_createdAt_idx" ON "SiteChatReaction"("customerId", "createdAt");

CREATE TABLE "SitePullReaction" (
    "copyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "emote" TEXT NOT NULL,
    "art" TEXT NOT NULL,
    "owner" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SitePullReaction_pkey" PRIMARY KEY ("copyId","customerId")
);
CREATE INDEX "SitePullReaction_customerId_createdAt_idx" ON "SitePullReaction"("customerId", "createdAt");

CREATE TABLE "SiteEmoteUnlock" (
    "customerId" TEXT NOT NULL,
    "emote" TEXT NOT NULL,
    "via" TEXT NOT NULL,
    "sparks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteEmoteUnlock_pkey" PRIMARY KEY ("customerId","emote")
);

-- Idle by default: an emote picked as an icon becomes the same BitBot's regular (still) icon. Site profiles only.
UPDATE "CardbitProfile"
SET "iconId" = regexp_replace("iconId", '-(hype|love|lol|shock|legend|club)$', '')
WHERE shop = 'cardbit-site'
  AND "iconId" ~ '^(latch|latch-gold|latch-holo|blazebit|driplink|mossbit|zappix|cryobyte|glitchog|phantab|nimbyte|wyrmware)-(hype|love|lol|shock|legend|club)$';
