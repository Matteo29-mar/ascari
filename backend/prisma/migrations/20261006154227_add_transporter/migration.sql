/*
  Warnings:

  - A unique constraint covering the columns `[transportRequestId]` on the table `Chat` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "TransportStatus" AS ENUM ('MATCHING', 'ACCEPTED', 'IN_PROGRESS', 'DELIVERED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransportCandidateStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TransportDocumentType" AS ENUM ('PICKUP', 'DELIVERY', 'OTHER');

-- AlterTable
ALTER TABLE "Car" ADD COLUMN     "transportFeeEur" INTEGER,
ADD COLUMN     "transportRequested" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Chat" ADD COLUMN     "transportRequestId" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "transportFeeEur" INTEGER;

-- AlterTable
ALTER TABLE "SaleHistory" ADD COLUMN     "transportFeeEur" INTEGER;

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransporterProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "logoUrl" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "radiusKm" INTEGER NOT NULL DEFAULT 70,
    "workStartMin" INTEGER NOT NULL DEFAULT 540,
    "workEndMin" INTEGER NOT NULL DEFAULT 1080,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransporterProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransporterSlot" (
    "id" SERIAL NOT NULL,
    "transporterId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransporterSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransportRequest" (
    "id" SERIAL NOT NULL,
    "carId" INTEGER NOT NULL,
    "paymentId" INTEGER NOT NULL,
    "sellerId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "transporterId" TEXT,
    "pickupAddress" TEXT NOT NULL,
    "pickupLat" DOUBLE PRECISION NOT NULL,
    "pickupLng" DOUBLE PRECISION NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "deliveryLat" DOUBLE PRECISION NOT NULL,
    "deliveryLng" DOUBLE PRECISION NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "feeEur" INTEGER NOT NULL,
    "status" "TransportStatus" NOT NULL DEFAULT 'MATCHING',
    "acceptedAt" TIMESTAMP(3),
    "pickedUpAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransportRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransportCandidate" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "transporterId" TEXT NOT NULL,
    "pickupDistanceKm" DOUBLE PRECISION NOT NULL,
    "deliveryDistanceKm" DOUBLE PRECISION NOT NULL,
    "status" "TransportCandidateStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransportCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransportDocument" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "type" "TransportDocumentType" NOT NULL DEFAULT 'OTHER',
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransportDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransporterCashout" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "transporterUserId" TEXT NOT NULL,
    "amountEur" INTEGER NOT NULL,
    "status" "CashoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "stripeTransferId" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransporterCashout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformSetting_key_key" ON "PlatformSetting"("key");

-- CreateIndex
CREATE UNIQUE INDEX "TransporterProfile_userId_key" ON "TransporterProfile"("userId");

-- CreateIndex
CREATE INDEX "TransporterProfile_latitude_longitude_idx" ON "TransporterProfile"("latitude", "longitude");

-- CreateIndex
CREATE INDEX "TransporterProfile_radiusKm_idx" ON "TransporterProfile"("radiusKm");

-- CreateIndex
CREATE INDEX "TransporterProfile_isActive_idx" ON "TransporterProfile"("isActive");

-- CreateIndex
CREATE INDEX "TransporterSlot_transporterId_startAt_idx" ON "TransporterSlot"("transporterId", "startAt");

-- CreateIndex
CREATE INDEX "TransporterSlot_transporterId_endAt_idx" ON "TransporterSlot"("transporterId", "endAt");

-- CreateIndex
CREATE UNIQUE INDEX "TransportRequest_paymentId_key" ON "TransportRequest"("paymentId");

-- CreateIndex
CREATE INDEX "TransportRequest_transporterId_scheduledAt_idx" ON "TransportRequest"("transporterId", "scheduledAt");

-- CreateIndex
CREATE INDEX "TransportRequest_sellerId_createdAt_idx" ON "TransportRequest"("sellerId", "createdAt");

-- CreateIndex
CREATE INDEX "TransportRequest_buyerId_createdAt_idx" ON "TransportRequest"("buyerId", "createdAt");

-- CreateIndex
CREATE INDEX "TransportRequest_status_idx" ON "TransportRequest"("status");

-- CreateIndex
CREATE INDEX "TransportCandidate_transporterId_status_idx" ON "TransportCandidate"("transporterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TransportCandidate_requestId_transporterId_key" ON "TransportCandidate"("requestId", "transporterId");

-- CreateIndex
CREATE INDEX "TransportDocument_requestId_createdAt_idx" ON "TransportDocument"("requestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TransporterCashout_requestId_key" ON "TransporterCashout"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "TransporterCashout_stripeTransferId_key" ON "TransporterCashout"("stripeTransferId");

-- CreateIndex
CREATE INDEX "TransporterCashout_transporterUserId_status_idx" ON "TransporterCashout"("transporterUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Chat_transportRequestId_key" ON "Chat"("transportRequestId");

-- AddForeignKey
ALTER TABLE "TransporterProfile" ADD CONSTRAINT "TransporterProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransporterSlot" ADD CONSTRAINT "TransporterSlot_transporterId_fkey" FOREIGN KEY ("transporterId") REFERENCES "TransporterProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportRequest" ADD CONSTRAINT "TransportRequest_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportRequest" ADD CONSTRAINT "TransportRequest_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportRequest" ADD CONSTRAINT "TransportRequest_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportRequest" ADD CONSTRAINT "TransportRequest_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportRequest" ADD CONSTRAINT "TransportRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportRequest" ADD CONSTRAINT "TransportRequest_transporterId_fkey" FOREIGN KEY ("transporterId") REFERENCES "TransporterProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportCandidate" ADD CONSTRAINT "TransportCandidate_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TransportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportCandidate" ADD CONSTRAINT "TransportCandidate_transporterId_fkey" FOREIGN KEY ("transporterId") REFERENCES "TransporterProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportDocument" ADD CONSTRAINT "TransportDocument_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TransportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransportDocument" ADD CONSTRAINT "TransportDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransporterCashout" ADD CONSTRAINT "TransporterCashout_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TransportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransporterCashout" ADD CONSTRAINT "TransporterCashout_transporterUserId_fkey" FOREIGN KEY ("transporterUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chat" ADD CONSTRAINT "Chat_transportRequestId_fkey" FOREIGN KEY ("transportRequestId") REFERENCES "TransportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
