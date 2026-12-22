// Adds the currencies and categories to an empty database, without the demo account.
// Safe to run again: a table that already has rows is left alone.
// Run with: npx tsx prisma/seed-reference.ts
import { PrismaClient } from '@prisma/client';
import {
  assetTypeData,
  currencyData,
  liabilityTypeData,
} from './reference-data';

const prisma = new PrismaClient();

async function main() {
  if ((await prisma.currency.count()) === 0) {
    await prisma.currency.createMany({ data: currencyData });
    console.log('Added currencies');
  }
  if ((await prisma.assetType.count()) === 0) {
    await prisma.assetType.createMany({ data: assetTypeData });
    console.log('Added asset types');
  }
  if ((await prisma.liabilityType.count()) === 0) {
    await prisma.liabilityType.createMany({ data: liabilityTypeData });
    console.log('Added liability types');
  }
}

main().finally(() => prisma.$disconnect());
