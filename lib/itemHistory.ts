import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { notFound, toDay } from './items';
import { BASE_CURRENCY, convert } from './money';
import { ensureRates, loadRateTable } from './rates';

export type ItemKind = 'ASSET' | 'LIABILITY';

export interface ItemPoint {
  date: Date;
  value: Prisma.Decimal; // in the item's own currency
  converted: Prisma.Decimal | null; // in the display currency; null if no rate exists
}

export interface ItemHistoryResult {
  name: string;
  currency: string; // the item's own currency
  displayCurrency: string;
  points: ItemPoint[]; // oldest first
  ratesError: string | null;
}

// Every recorded balance of one item, as it was and in the user's display currency
// (converted with the rate of each balance's own day). Only the owner can read it.
export async function itemHistory(
  userId: string,
  kind: ItemKind,
  id: string,
): Promise<ItemHistoryResult> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { displayCurrency: { select: { code: true } } },
  });
  const displayCurrency = user.displayCurrency?.code ?? BASE_CURRENCY;

  const item =
    kind === 'ASSET'
      ? await prisma.asset.findFirst({
          where: { id, userId },
          select: {
            name: true,
            currency: { select: { code: true } },
            assetHistory: {
              select: { timestamp: true, value: true },
              orderBy: { timestamp: 'asc' },
            },
          },
        })
      : await prisma.liability.findFirst({
          where: { id, userId },
          select: {
            name: true,
            currency: { select: { code: true } },
            liabilityHistory: {
              select: { timestamp: true, value: true },
              orderBy: { timestamp: 'asc' },
            },
          },
        });
  if (!item) throw notFound();

  const rows = 'assetHistory' in item ? item.assetHistory : item.liabilityHistory;
  const currency = item.currency.code;

  let ratesError: string | null = null;
  let table = new Map() as Awaited<ReturnType<typeof loadRateTable>>;
  if (currency !== displayCurrency && rows.length > 0) {
    try {
      await ensureRates(rows[0].timestamp, toDay(new Date()));
    } catch (error) {
      console.error('Could not fetch exchange rates:', error);
      ratesError =
        'Exchange rates could not be updated. Converted amounts may be out of date.';
    }
    table = await loadRateTable(rows[0].timestamp, rows[rows.length - 1].timestamp);
  }

  const points = rows.map((row) => ({
    date: row.timestamp,
    value: row.value,
    converted:
      currency === displayCurrency
        ? row.value
        : convert(row.value, currency, displayCurrency, row.timestamp.getTime(), table),
  }));
  return { name: item.name, currency, displayCurrency, points, ratesError };
}
