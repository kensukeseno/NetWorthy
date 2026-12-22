// Adds any missing currencies and categories to a database, without the demo account.
// Safe to run again: anything that already exists (matched by code or name) is left
// alone, and new entries are added at the end, so existing ids never change.
// Run with: npx tsx prisma/seed-reference.ts
import { PrismaClient } from '@prisma/client';
import {
  assetTypeData,
  currencyData,
  liabilityTypeData,
} from './reference-data';

const prisma = new PrismaClient();

async function main() {
  const haveCurrencies = new Set((await prisma.currency.findMany()).map((c) => c.code));
  for (const currency of currencyData) {
    if (!haveCurrencies.has(currency.code)) {
      await prisma.currency.create({ data: currency });
      console.log('Added currency', currency.code);
    }
  }
  const haveAssetTypes = new Set((await prisma.assetType.findMany()).map((t) => t.name));
  for (const type of assetTypeData) {
    if (!haveAssetTypes.has(type.name)) {
      await prisma.assetType.create({ data: type });
      console.log('Added asset type', type.name);
    }
  }
  const haveLiabilityTypes = new Set((await prisma.liabilityType.findMany()).map((t) => t.name));
  for (const type of liabilityTypeData) {
    if (!haveLiabilityTypes.has(type.name)) {
      await prisma.liabilityType.create({ data: type });
      console.log('Added liability type', type.name);
    }
  }
}

main().finally(() => prisma.$disconnect());
