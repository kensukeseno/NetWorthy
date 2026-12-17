-- Items get a date acquired and notes. History is one balance per item per day,
-- and is deleted together with its item.
--
-- The new required column is added in steps so that existing rows keep working:
-- add it empty, fill it in, then make it required.

-- DropForeignKey
ALTER TABLE "AssetHistory" DROP CONSTRAINT "AssetHistory_assetId_fkey";

-- DropForeignKey
ALTER TABLE "LiabilityHistory" DROP CONSTRAINT "LiabilityHistory_liabilityId_fkey";

-- History dates are whole days (midnight UTC). Keep the latest balance of each day,
-- then cut the time off.
DELETE FROM "AssetHistory" a USING "AssetHistory" b
  WHERE a."assetId" = b."assetId"
    AND date_trunc('day', a."timestamp") = date_trunc('day', b."timestamp")
    AND (a."timestamp" < b."timestamp" OR (a."timestamp" = b."timestamp" AND a."id" < b."id"));
UPDATE "AssetHistory" SET "timestamp" = date_trunc('day', "timestamp");

DELETE FROM "LiabilityHistory" a USING "LiabilityHistory" b
  WHERE a."liabilityId" = b."liabilityId"
    AND date_trunc('day', a."timestamp") = date_trunc('day', b."timestamp")
    AND (a."timestamp" < b."timestamp" OR (a."timestamp" = b."timestamp" AND a."id" < b."id"));
UPDATE "LiabilityHistory" SET "timestamp" = date_trunc('day', "timestamp");

-- AlterTable: Asset
ALTER TABLE "Asset" ADD COLUMN "acquiredAt" TIMESTAMP(3),
ADD COLUMN "notes" TEXT;

-- The date acquired is the date of the first balance, or the day the item was created
UPDATE "Asset" a SET "acquiredAt" = COALESCE(
  (SELECT MIN(h."timestamp") FROM "AssetHistory" h WHERE h."assetId" = a."id"),
  date_trunc('day', a."createdAt")
);

-- Every item has at least one balance, dated the day it was acquired
INSERT INTO "AssetHistory" ("assetId", "value", "timestamp")
  SELECT a."id", a."value", a."acquiredAt" FROM "Asset" a
  WHERE NOT EXISTS (SELECT 1 FROM "AssetHistory" h WHERE h."assetId" = a."id");

ALTER TABLE "Asset" ALTER COLUMN "acquiredAt" SET NOT NULL;

-- AlterTable: Liability
ALTER TABLE "Liability" ADD COLUMN "acquiredAt" TIMESTAMP(3),
ADD COLUMN "notes" TEXT;

UPDATE "Liability" l SET "acquiredAt" = COALESCE(
  (SELECT MIN(h."timestamp") FROM "LiabilityHistory" h WHERE h."liabilityId" = l."id"),
  date_trunc('day', l."createdAt")
);

INSERT INTO "LiabilityHistory" ("liabilityId", "value", "timestamp")
  SELECT l."id", l."value", l."acquiredAt" FROM "Liability" l
  WHERE NOT EXISTS (SELECT 1 FROM "LiabilityHistory" h WHERE h."liabilityId" = l."id");

ALTER TABLE "Liability" ALTER COLUMN "acquiredAt" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "AssetHistory_assetId_timestamp_key" ON "AssetHistory"("assetId", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "LiabilityHistory_liabilityId_timestamp_key" ON "LiabilityHistory"("liabilityId", "timestamp");

-- AddForeignKey
ALTER TABLE "AssetHistory" ADD CONSTRAINT "AssetHistory_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiabilityHistory" ADD CONSTRAINT "LiabilityHistory_liabilityId_fkey" FOREIGN KEY ("liabilityId") REFERENCES "Liability"("id") ON DELETE CASCADE ON UPDATE CASCADE;
