import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { BASE_CURRENCY, RateRow, RateTable, buildRateTable, MAX_RATE_AGE_DAYS } from './money';

// Getting exchange rates from Frankfurter (https://frankfurter.dev), which
// publishes the European Central Bank's daily rates. It needs no API key, and
// every request is made by the server, never by the browser.

export interface DailyRates {
  date: Date; // midnight UTC
  rates: Record<string, string>; // currency code -> units per US dollar
}

// Where rates come from. Tests replace it with a fake.
export type RateSource = (from: Date, to: Date) => Promise<DailyRates[]>;

const DAY_MS = 24 * 60 * 60 * 1000;
// The ECB has no rates before this day
const EARLIEST_RATE_DATE = new Date(Date.UTC(1999, 0, 4));
const CHUNK_DAYS = 365;
// After a top-up attempt, do not ask again for this long
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export const frankfurter: RateSource = async (from, to) => {
  const result: DailyRates[] = [];
  for (let start = from.getTime(); start <= to.getTime(); start += CHUNK_DAYS * DAY_MS) {
    const end = Math.min(start + (CHUNK_DAYS - 1) * DAY_MS, to.getTime());
    const url = `https://api.frankfurter.dev/v1/${ymd(new Date(start))}..${ymd(new Date(end))}?base=${BASE_CURRENCY}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      throw new Error(`The exchange rate service answered ${response.status}.`);
    }
    const body = (await response.json()) as {
      rates: Record<string, Record<string, number>>;
    };
    for (const [date, rates] of Object.entries(body.rates)) {
      result.push({
        date: new Date(`${date}T00:00:00.000Z`),
        // String() keeps the number exactly as the service wrote it
        rates: Object.fromEntries(Object.entries(rates).map(([c, r]) => [c, String(r)])),
      });
    }
  }
  return result;
};

let source: RateSource = frankfurter;
let lastTopUp = 0;

// For tests: use a different source and forget earlier attempts
export function setRateSource(next: RateSource) {
  source = next;
  lastTopUp = 0;
}

// Fetch and store the rates for a range of days
async function fetchAndStore(from: Date, to: Date) {
  const days = await source(from, to);
  const currencies = await prisma.currency.findMany({
    where: { code: { not: BASE_CURRENCY } },
    select: { id: true, code: true },
  });
  const data: Prisma.ExchangeRateCreateManyInput[] = [];
  for (const day of days) {
    for (const currency of currencies) {
      const rate = day.rates[currency.code];
      if (rate !== undefined) {
        data.push({ date: day.date, currencyId: currency.id, rate: new Prisma.Decimal(rate) });
      }
    }
  }
  if (data.length > 0) {
    await prisma.exchangeRate.createMany({ data, skipDuplicates: true });
  }
}

// Make sure rates are stored for every day from `oldest` up to `today`.
// Throws if the service cannot be reached; rates already stored stay as they are.
export async function ensureRates(
  oldest: Date,
  today: Date,
  force = false,
): Promise<void> {
  const start = new Date(Math.max(oldest.getTime(), EARLIEST_RATE_DATE.getTime()));
  const { _min, _max } = await prisma.exchangeRate.aggregate({
    _min: { date: true },
    _max: { date: true },
  });

  if (!_min.date || !_max.date) {
    await fetchAndStore(start, today);
    lastTopUp = Date.now();
    return;
  }
  // Older history than any stored rate
  if (start < _min.date) {
    await fetchAndStore(start, _min.date);
  }
  // Newer days than any stored rate. Weekends bring nothing new, so ask at most
  // once every few hours.
  if (_max.date < today && (force || Date.now() - lastTopUp > RETRY_AFTER_MS)) {
    // After a failure, try again in 5 minutes rather than at every request
    lastTopUp = Date.now() - RETRY_AFTER_MS + 5 * 60 * 1000;
    await fetchAndStore(_max.date, today);
    lastTopUp = Date.now();
  }
}

// The stored rates that can apply to days between `from` and `to`
export async function loadRateTable(from: Date, to: Date): Promise<RateTable> {
  const rows = await prisma.exchangeRate.findMany({
    where: {
      date: {
        gte: new Date(from.getTime() - MAX_RATE_AGE_DAYS * DAY_MS),
        lte: to,
      },
    },
    select: { date: true, rate: true, currency: { select: { code: true } } },
  });
  const rateRows: RateRow[] = rows.map((r) => ({
    code: r.currency.code,
    date: r.date,
    rate: r.rate,
  }));
  return buildRateTable(rateRows);
}

// The daily update run by Cloud Scheduler: fetch every day since the oldest balance
// of any user, ignoring the "asked recently" pause. Throws if the service is down.
export async function updateRates(
  now: Date = new Date(),
): Promise<{ before: number; after: number }> {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [asset, liability] = await Promise.all([
    prisma.assetHistory.aggregate({ _min: { timestamp: true } }),
    prisma.liabilityHistory.aggregate({ _min: { timestamp: true } }),
  ]);
  const oldest = [asset._min.timestamp, liability._min.timestamp]
    .filter((d): d is Date => d !== null)
    // With no history yet, start a month back
    .reduce((min, d) => (d < min ? d : min), new Date(today.getTime() - 30 * DAY_MS));
  const before = await prisma.exchangeRate.count();
  await ensureRates(oldest, today, true);
  return { before, after: await prisma.exchangeRate.count() };
}
