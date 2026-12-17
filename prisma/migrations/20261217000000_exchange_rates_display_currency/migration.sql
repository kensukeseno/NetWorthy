-- AlterTable
ALTER TABLE "User" ADD COLUMN     "displayCurrencyId" INTEGER;

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" SERIAL NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "currencyId" INTEGER NOT NULL,
    "rate" DECIMAL(24,10) NOT NULL,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExchangeRate_date_currencyId_key" ON "ExchangeRate"("date", "currencyId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_displayCurrencyId_fkey" FOREIGN KEY ("displayCurrencyId") REFERENCES "Currency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_currencyId_fkey" FOREIGN KEY ("currencyId") REFERENCES "Currency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
