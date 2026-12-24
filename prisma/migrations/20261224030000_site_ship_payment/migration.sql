-- Pay to Ship: one live postage quote and its card payment. New table only; nothing existing changes.
CREATE TABLE "SiteShipPayment" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUOTED',
    "copyIds" JSONB NOT NULL,
    "address" JSONB NOT NULL,
    "cents" INTEGER NOT NULL,
    "carrier" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "serviceToken" TEXT NOT NULL,
    "days" INTEGER,
    "parcel" JSONB NOT NULL,
    "ip" TEXT,
    "staffTest" BOOLEAN NOT NULL DEFAULT false,
    "sessionId" TEXT,
    "paymentId" TEXT,
    "shipmentId" TEXT,
    "refundId" TEXT,
    "reason" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteShipPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SiteShipPayment_sessionId_key" ON "SiteShipPayment"("sessionId");
CREATE UNIQUE INDEX "SiteShipPayment_paymentId_key" ON "SiteShipPayment"("paymentId");
CREATE UNIQUE INDEX "SiteShipPayment_shipmentId_key" ON "SiteShipPayment"("shipmentId");
CREATE INDEX "SiteShipPayment_customerId_createdAt_idx" ON "SiteShipPayment"("customerId", "createdAt");
CREATE INDEX "SiteShipPayment_status_createdAt_idx" ON "SiteShipPayment"("status", "createdAt");
