import { GraphQLError } from 'graphql';
import { Prisma } from '@prisma/client';
import prisma from './prisma';

// Rules for assets and liabilities ("items"):
//
// - An item has a current value and a history of dated balances.
// - There is one balance per item per day. Adding a balance for a day that
//   already has one replaces it. This is how a mistake is corrected.
// - The current value is always the latest balance. A backdated balance
//   changes the history but not the current value.
// - Creating an item writes its first balance, dated the day it was acquired.
// - Dates are whole days, stored as midnight UTC.
// - Every operation only touches the signed-in user's own items.

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AMOUNT = new Prisma.Decimal('1e15');

export function userError(message: string, code = 'BAD_USER_INPUT') {
  return new GraphQLError(message, { extensions: { code } });
}

const notFound = () => userError('Item not found.', 'NOT_FOUND');

// Cut the time off a date: midnight UTC of the same UTC day
export function toDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

// A valid balance date: not before 1900 and not in the future.
// One day of slack is allowed because it can already be tomorrow in UTC
// where the user lives.
export function checkDay(date: Date): Date {
  if (Number.isNaN(date.getTime())) {
    throw userError('Enter a valid date.');
  }
  const day = toDay(date);
  if (day.getUTCFullYear() < 1900) {
    throw userError('The date is too far in the past.');
  }
  if (day.getTime() > toDay(new Date()).getTime() + DAY_MS) {
    throw userError('The date cannot be in the future.');
  }
  return day;
}

export function checkAmount(value: Prisma.Decimal): Prisma.Decimal {
  if (!value.isFinite()) {
    throw userError('Enter a valid amount.');
  }
  if (value.isNegative()) {
    throw userError('The amount cannot be negative.');
  }
  if (value.gte(MAX_AMOUNT)) {
    throw userError('The amount is too large.');
  }
  return value;
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw userError('Enter a name.');
  }
  if (trimmed.length > 100) {
    throw userError('The name must be 100 characters or fewer.');
  }
  return trimmed;
}

function checkNotes(notes?: string | null): string | null {
  const trimmed = notes?.trim() ?? '';
  if (trimmed.length > 1000) {
    throw userError('The notes must be 1000 characters or fewer.');
  }
  return trimmed === '' ? null : trimmed;
}

const formatDay = (date: Date) => date.toISOString().slice(0, 10);

export interface ItemDetails {
  name: string;
  typeId: number;
  currencyId: number;
  acquiredAt: Date;
  notes?: string | null;
}

export interface NewItem extends ItemDetails {
  value: Prisma.Decimal;
}

export interface NewLiability extends NewItem {
  referenceUrl?: string | null;
  monthlyPayment?: Prisma.Decimal | null;
  interestRate?: Prisma.Decimal | null;
}

// ---------------------------------------------------------------- assets

async function checkAssetReferences(typeId: number, currencyId: number) {
  const [type, currency] = await Promise.all([
    prisma.assetType.findUnique({ where: { id: typeId } }),
    prisma.currency.findUnique({ where: { id: currencyId } }),
  ]);
  if (!type) throw userError('Choose a valid category.');
  if (!currency) throw userError('Choose a valid currency.');
}

// Create an asset with its first balance. Returns the new asset's ID.
export async function createAsset(userId: string, input: NewItem) {
  const acquiredAt = checkDay(input.acquiredAt);
  const value = checkAmount(input.value);
  const name = checkName(input.name);
  const notes = checkNotes(input.notes);
  await checkAssetReferences(input.typeId, input.currencyId);

  const asset = await prisma.asset.create({
    data: {
      userId,
      name,
      typeId: input.typeId,
      currencyId: input.currencyId,
      value,
      acquiredAt,
      notes,
      assetHistory: { create: { value, timestamp: acquiredAt } },
    },
    select: { id: true },
  });
  return asset.id;
}

// Add (or replace) the balance of one day, then set the current value to the latest balance
export async function updateAssetBalance(
  userId: string,
  id: string,
  rawValue: Prisma.Decimal,
  rawDate: Date,
) {
  const value = checkAmount(rawValue);
  const date = checkDay(rawDate);

  await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findFirst({ where: { id, userId } });
    if (!asset) throw notFound();
    if (date < asset.acquiredAt) {
      throw userError(
        `The balance cannot be dated before the date acquired (${formatDay(asset.acquiredAt)}).`,
      );
    }

    await tx.assetHistory.upsert({
      where: { assetId_timestamp: { assetId: id, timestamp: date } },
      create: { assetId: id, timestamp: date, value },
      update: { value },
    });

    const latest = await tx.assetHistory.findFirstOrThrow({
      where: { assetId: id },
      orderBy: { timestamp: 'desc' },
    });
    await tx.asset.update({
      where: { id },
      data: { value: latest.value, updatedAt: new Date() },
    });
  });
}

// Change an asset's details. Its balances are not touched, except that moving
// the date acquired also moves the first balance, which sits on that date.
export async function updateAsset(
  userId: string,
  id: string,
  input: ItemDetails,
) {
  const acquiredAt = checkDay(input.acquiredAt);
  const name = checkName(input.name);
  const notes = checkNotes(input.notes);
  await checkAssetReferences(input.typeId, input.currencyId);

  await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findFirst({ where: { id, userId } });
    if (!asset) throw notFound();

    if (acquiredAt.getTime() !== asset.acquiredAt.getTime()) {
      const points = await tx.assetHistory.findMany({
        where: { assetId: id },
        orderBy: { timestamp: 'asc' },
        take: 2,
      });
      const [first, second] = points;
      if (first && first.timestamp.getTime() === asset.acquiredAt.getTime()) {
        if (second && acquiredAt >= second.timestamp) {
          throw userError(
            `The date acquired must be before your next balance (${formatDay(second.timestamp)}).`,
          );
        }
        await tx.assetHistory.update({
          where: { id: first.id },
          data: { timestamp: acquiredAt },
        });
      } else if (first && acquiredAt > first.timestamp) {
        throw userError(
          `The date acquired cannot be after your first balance (${formatDay(first.timestamp)}).`,
        );
      }
    }

    await tx.asset.update({
      where: { id },
      data: {
        name,
        typeId: input.typeId,
        currencyId: input.currencyId,
        acquiredAt,
        notes,
        updatedAt: new Date(),
      },
    });
  });
}

// ----------------------------------------------------------- liabilities

async function checkLiabilityReferences(typeId: number, currencyId: number) {
  const [type, currency] = await Promise.all([
    prisma.liabilityType.findUnique({ where: { id: typeId } }),
    prisma.currency.findUnique({ where: { id: currencyId } }),
  ]);
  if (!type) throw userError('Choose a valid category.');
  if (!currency) throw userError('Choose a valid currency.');
}

function checkOptionalAmount(value?: Prisma.Decimal | null) {
  return value == null ? null : checkAmount(value);
}

// Create a liability with its first balance. Returns the new liability's ID.
export async function createLiability(userId: string, input: NewLiability) {
  const acquiredAt = checkDay(input.acquiredAt);
  const value = checkAmount(input.value);
  const name = checkName(input.name);
  const notes = checkNotes(input.notes);
  const monthlyPayment = checkOptionalAmount(input.monthlyPayment);
  const interestRate = checkOptionalAmount(input.interestRate);
  await checkLiabilityReferences(input.typeId, input.currencyId);

  const liability = await prisma.liability.create({
    data: {
      userId,
      name,
      typeId: input.typeId,
      currencyId: input.currencyId,
      value,
      acquiredAt,
      notes,
      referenceUrl: input.referenceUrl ?? null,
      monthlyPayment,
      interestRate,
      liabilityHistory: { create: { value, timestamp: acquiredAt } },
    },
    select: { id: true },
  });
  return liability.id;
}

export async function updateLiabilityBalance(
  userId: string,
  id: string,
  rawValue: Prisma.Decimal,
  rawDate: Date,
) {
  const value = checkAmount(rawValue);
  const date = checkDay(rawDate);

  await prisma.$transaction(async (tx) => {
    const liability = await tx.liability.findFirst({ where: { id, userId } });
    if (!liability) throw notFound();
    if (date < liability.acquiredAt) {
      throw userError(
        `The balance cannot be dated before the date incurred (${formatDay(liability.acquiredAt)}).`,
      );
    }

    await tx.liabilityHistory.upsert({
      where: { liabilityId_timestamp: { liabilityId: id, timestamp: date } },
      create: { liabilityId: id, timestamp: date, value },
      update: { value },
    });

    const latest = await tx.liabilityHistory.findFirstOrThrow({
      where: { liabilityId: id },
      orderBy: { timestamp: 'desc' },
    });
    await tx.liability.update({
      where: { id },
      data: { value: latest.value, updatedAt: new Date() },
    });
  });
}

export async function updateLiability(
  userId: string,
  id: string,
  input: ItemDetails,
) {
  const acquiredAt = checkDay(input.acquiredAt);
  const name = checkName(input.name);
  const notes = checkNotes(input.notes);
  await checkLiabilityReferences(input.typeId, input.currencyId);

  await prisma.$transaction(async (tx) => {
    const liability = await tx.liability.findFirst({ where: { id, userId } });
    if (!liability) throw notFound();

    if (acquiredAt.getTime() !== liability.acquiredAt.getTime()) {
      const points = await tx.liabilityHistory.findMany({
        where: { liabilityId: id },
        orderBy: { timestamp: 'asc' },
        take: 2,
      });
      const [first, second] = points;
      if (first && first.timestamp.getTime() === liability.acquiredAt.getTime()) {
        if (second && acquiredAt >= second.timestamp) {
          throw userError(
            `The date incurred must be before your next balance (${formatDay(second.timestamp)}).`,
          );
        }
        await tx.liabilityHistory.update({
          where: { id: first.id },
          data: { timestamp: acquiredAt },
        });
      } else if (first && acquiredAt > first.timestamp) {
        throw userError(
          `The date incurred cannot be after your first balance (${formatDay(first.timestamp)}).`,
        );
      }
    }

    await tx.liability.update({
      where: { id },
      data: {
        name,
        typeId: input.typeId,
        currencyId: input.currencyId,
        acquiredAt,
        notes,
        updatedAt: new Date(),
      },
    });
  });
}

export { notFound };
