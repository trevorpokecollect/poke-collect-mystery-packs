-- CreateTable
CREATE TABLE "SiteTradeInterest" (
    "id" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteTradeInterest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SiteTradeInterest_copyId_customerId_key" ON "SiteTradeInterest"("copyId", "customerId");

-- CreateIndex
CREATE INDEX "SiteTradeInterest_customerId_createdAt_idx" ON "SiteTradeInterest"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "SiteTradeInterest_ownerId_createdAt_idx" ON "SiteTradeInterest"("ownerId", "createdAt");
