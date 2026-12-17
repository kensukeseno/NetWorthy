import { graphql } from 'graphql';
import prisma from '../lib/prisma';
import { schema } from '../src/pothos/schema';
import { setRateSource } from '../lib/rates';

// Empty every table and add the reference data every test needs:
// 2 currencies, 2 asset types, 2 liability types and 2 users (A and B).
export async function resetDatabase() {
  // Tests never reach the real exchange rate service
  setRateSource(async () => {
    throw new Error('No network in tests');
  });
  await prisma.$executeRawUnsafe(
    `TRUNCATE "User", "Account", "Session", "Asset", "AssetHistory", "AssetType",
       "Currency", "ExchangeRate", "Liability", "LiabilityHistory", "LiabilityType" RESTART IDENTITY CASCADE`,
  );
  await prisma.currency.createMany({
    data: [
      { code: 'USD', country: 'us' },
      { code: 'EUR', country: 'eu' },
    ],
  });
  await prisma.assetType.createMany({ data: [{ name: 'cash' }, { name: 'stock' }] });
  await prisma.liabilityType.createMany({
    data: [{ name: 'mortgage' }, { name: 'auto_loan' }],
  });
  await prisma.user.createMany({
    data: [
      { id: 'user-a', email: 'a@test.com', name: 'A' },
      { id: 'user-b', email: 'b@test.com', name: 'B' },
    ],
  });
}

// Run a GraphQL operation as the given user (null = signed out)
export async function run(
  userId: string | null,
  source: string,
  variableValues?: Record<string, unknown>,
) {
  const result = await graphql({
    schema,
    source,
    variableValues,
    contextValue: { userId },
  });
  // Convert dates and decimals to text, as they are when sent over HTTP
  return JSON.parse(JSON.stringify(result)) as typeof result;
}

// Run an operation that must succeed, and return its data
export async function runOk<T = Record<string, any>>( // eslint-disable-line @typescript-eslint/no-explicit-any
  userId: string | null,
  source: string,
  variableValues?: Record<string, unknown>,
): Promise<T> {
  const result = await run(userId, source, variableValues);
  if (result.errors) {
    throw new Error(result.errors.map((e) => e.message).join('; '));
  }
  return result.data as T;
}

// Midnight UTC of a date written as YYYY-MM-DD
export function day(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}
