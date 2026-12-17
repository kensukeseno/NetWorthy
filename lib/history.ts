import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { toDay, userError } from './items';

export type HistoryScale = 'YEAR' | 'MONTH' | 'DAY';

export interface HistoryPoint {
  date: Date;
  asset: Prisma.Decimal;
  liability: Prisma.Decimal;
  networth: Prisma.Decimal;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_POINTS = 1000;

// The first period start strictly after `date`
function nextPeriodStart(date: Date, scale: HistoryScale): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  if (scale === 'YEAR') return new Date(Date.UTC(y + 1, 0, 1));
  if (scale === 'MONTH') return new Date(Date.UTC(y, m + 1, 1));
  return new Date(date.getTime() + DAY_MS);
}

// The days to report: `from`, then every period start between the two,
// then `to`, so the graph covers the whole range asked for.
export function historyDates(from: Date, to: Date, scale: HistoryScale): Date[] {
  const start = toDay(from);
  const end = toDay(to);
  if (start > end) {
    throw userError('The start date must not be after the end date.');
  }

  const dates = [start];
  let next = nextPeriodStart(start, scale);
  while (next < end) {
    dates.push(next);
    if (dates.length > MAX_POINTS) {
      throw userError('That date range is too large for this scale.');
    }
    next = nextPeriodStart(next, scale);
  }
  if (end > start) dates.push(end);
  return dates;
}

interface Balance {
  time: number;
  value: Prisma.Decimal;
}

// Each item's balances, oldest first
function groupBalances(
  rows: { itemId: string; value: Prisma.Decimal; timestamp: Date }[],
) {
  const byItem = new Map<string, Balance[]>();
  for (const row of rows) {
    const list = byItem.get(row.itemId) ?? [];
    list.push({ time: row.timestamp.getTime(), value: row.value });
    byItem.set(row.itemId, list);
  }
  return [...byItem.values()];
}

// The total of every item's latest balance on or before `time`.
// An item with no balance that early does not exist yet, and counts as zero.
function totalAt(items: Balance[][], time: number): Prisma.Decimal {
  let total = new Prisma.Decimal(0);
  for (const balances of items) {
    let low = 0;
    let high = balances.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (balances[middle].time <= time) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    if (found >= 0) total = total.plus(balances[found].value);
  }
  return total;
}

// Totals of the user's assets and liabilities over time, in one request.
// Amounts are added as exact decimals; nothing is converted between currencies yet.
export async function history(
  userId: string,
  from: Date,
  to: Date,
  scale: HistoryScale,
): Promise<HistoryPoint[]> {
  const dates = historyDates(from, to, scale);

  const [assetRows, liabilityRows] = await Promise.all([
    prisma.assetHistory.findMany({
      where: { asset: { userId } },
      select: { assetId: true, value: true, timestamp: true },
      orderBy: { timestamp: 'asc' },
    }),
    prisma.liabilityHistory.findMany({
      where: { liability: { userId } },
      select: { liabilityId: true, value: true, timestamp: true },
      orderBy: { timestamp: 'asc' },
    }),
  ]);

  const assets = groupBalances(
    assetRows.map((r) => ({ itemId: r.assetId, value: r.value, timestamp: r.timestamp })),
  );
  const liabilities = groupBalances(
    liabilityRows.map((r) => ({
      itemId: r.liabilityId,
      value: r.value,
      timestamp: r.timestamp,
    })),
  );

  return dates.map((date) => {
    const asset = totalAt(assets, date.getTime());
    const liability = totalAt(liabilities, date.getTime());
    return { date, asset, liability, networth: asset.minus(liability) };
  });
}
