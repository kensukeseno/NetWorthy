import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { toDay, userError } from './items';
import { BASE_CURRENCY, convert } from './money';
import { ensureRates, loadRateTable } from './rates';

export type HistoryScale = 'YEAR' | 'MONTH' | 'DAY';

export interface HistoryPoint {
  date: Date;
  asset: Prisma.Decimal;
  liability: Prisma.Decimal;
  networth: Prisma.Decimal;
}

export interface HistoryResult {
  currency: string; // the currency of every amount, the user's display currency
  points: HistoryPoint[];
  excluded: string[]; // items left out because no exchange rate was available
  ratesError: string | null; // set if rates could not be fetched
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

interface Item {
  name: string;
  currency: string;
  balances: Balance[]; // oldest first
}

// Group balance rows into items
function groupItems(
  rows: {
    itemId: string;
    name: string;
    currency: string;
    value: Prisma.Decimal;
    timestamp: Date;
  }[],
): Item[] {
  const byItem = new Map<string, Item>();
  for (const row of rows) {
    const item = byItem.get(row.itemId) ?? {
      name: row.name,
      currency: row.currency,
      balances: [],
    };
    item.balances.push({ time: row.timestamp.getTime(), value: row.value });
    byItem.set(row.itemId, item);
  }
  return [...byItem.values()];
}

// The latest balance on or before `time`, or null if the item does not exist yet
function balanceAt(balances: Balance[], time: number): Balance | null {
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
  return found >= 0 ? balances[found] : null;
}

// Totals of the user's assets and liabilities over time, in one request.
// Every balance is converted to the user's display currency with the rate of
// the day it is counted on. Amounts are exact decimals.
export async function history(
  userId: string,
  from: Date,
  to: Date,
  scale: HistoryScale,
): Promise<HistoryResult> {
  const dates = historyDates(from, to, scale);

  const [user, assetRows, liabilityRows] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { displayCurrency: { select: { code: true } } },
    }),
    prisma.assetHistory.findMany({
      where: { asset: { userId } },
      select: {
        assetId: true,
        value: true,
        timestamp: true,
        asset: { select: { name: true, currency: { select: { code: true } } } },
      },
      orderBy: { timestamp: 'asc' },
    }),
    prisma.liabilityHistory.findMany({
      where: { liability: { userId } },
      select: {
        liabilityId: true,
        value: true,
        timestamp: true,
        liability: { select: { name: true, currency: { select: { code: true } } } },
      },
      orderBy: { timestamp: 'asc' },
    }),
  ]);
  const display = user.displayCurrency?.code ?? BASE_CURRENCY;

  const assets = groupItems(
    assetRows.map((r) => ({
      itemId: r.assetId,
      name: r.asset.name,
      currency: r.asset.currency.code,
      value: r.value,
      timestamp: r.timestamp,
    })),
  );
  const liabilities = groupItems(
    liabilityRows.map((r) => ({
      itemId: r.liabilityId,
      name: r.liability.name,
      currency: r.liability.currency.code,
      value: r.value,
      timestamp: r.timestamp,
    })),
  );
  const items = [...assets, ...liabilities];

  // Rates are only needed when something is not already in the display currency
  let ratesError: string | null = null;
  const needsRates = items.some((item) => item.currency !== display);
  if (needsRates) {
    const oldest = items.reduce(
      (min, item) => Math.min(min, item.balances[0].time),
      Infinity,
    );
    try {
      await ensureRates(new Date(oldest), toDay(new Date()));
    } catch (error) {
      console.error('Could not fetch exchange rates:', error);
      ratesError =
        'Exchange rates could not be updated. Converted amounts may be out of date.';
    }
  }
  const table = needsRates
    ? await loadRateTable(dates[0], dates[dates.length - 1])
    : new Map();

  const excluded = new Set<string>();
  const totalAt = (list: Item[], time: number) => {
    let total = new Prisma.Decimal(0);
    for (const item of list) {
      const balance = balanceAt(item.balances, time);
      if (!balance) continue; // not acquired yet
      const value = convert(balance.value, item.currency, display, time, table);
      if (value === null) excluded.add(item.name);
      else total = total.plus(value);
    }
    return total;
  };

  const points = dates.map((date) => {
    const asset = totalAt(assets, date.getTime());
    const liability = totalAt(liabilities, date.getTime());
    return { date, asset, liability, networth: asset.minus(liability) };
  });
  return { currency: display, points, excluded: [...excluded].sort(), ratesError };
}

// Totals as of today, in the display currency
export function summary(userId: string): Promise<HistoryResult> {
  const today = toDay(new Date());
  return history(userId, today, today, 'DAY');
}
