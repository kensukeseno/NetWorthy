import { Prisma } from '@prisma/client';

// Exchange rates and conversion. Pure functions with no database access,
// so the maths can be tested on its own.
//
// A rate says how many units of a currency one US dollar buys on a day.
// USD is the base: its rate is always 1 and it is never stored.

// Division needs more digits than the default 20, so amounts never lose cents
const Money = Prisma.Decimal.clone({ precision: 40 });

export const BASE_CURRENCY = 'USD';

// A day without a rate (weekend, holiday) uses the nearest earlier day.
// If the newest rate is older than this many days it is not trusted.
export const MAX_RATE_AGE_DAYS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RateRow {
  code: string;
  date: Date;
  rate: Prisma.Decimal;
}

// Each currency's rates, oldest first
export type RateTable = Map<string, { time: number; rate: Prisma.Decimal }[]>;

export function buildRateTable(rows: RateRow[]): RateTable {
  const table: RateTable = new Map();
  for (const row of rows) {
    const list = table.get(row.code) ?? [];
    list.push({ time: row.date.getTime(), rate: row.rate });
    table.set(row.code, list);
  }
  for (const list of table.values()) list.sort((a, b) => a.time - b.time);
  return table;
}

// The rate for a currency on a day, or null if there is none
export function rateOn(
  table: RateTable,
  code: string,
  time: number,
): Prisma.Decimal | null {
  if (code === BASE_CURRENCY) return new Money(1);
  const list = table.get(code);
  if (!list) return null;

  // Binary search for the latest rate on or before the day
  let low = 0;
  let high = list.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (list[middle].time <= time) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  if (found < 0) return null;
  if (time - list[found].time > MAX_RATE_AGE_DAYS * DAY_MS) return null;
  return list[found].rate;
}

// Convert an amount from one currency to another using the rates of one day.
// Returns null when either currency has no rate for that day.
// The result is rounded to 8 decimal places, far below a cent.
export function convert(
  amount: Prisma.Decimal,
  from: string,
  to: string,
  time: number,
  table: RateTable,
): Prisma.Decimal | null {
  if (from === to) return new Money(amount);
  const fromRate = rateOn(table, from, time);
  const toRate = rateOn(table, to, time);
  if (!fromRate || !toRate) return null;
  // Through the dollar: amount / rate(from) is in USD, times rate(to) is the result
  return new Money(amount)
    .div(fromRate)
    .times(toRate)
    .toDecimalPlaces(8);
}
