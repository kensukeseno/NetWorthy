import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import prisma from '../lib/prisma';
import { buildRateTable, convert, rateOn } from '../lib/money';
import { ensureRates, setRateSource, type DailyRates } from '../lib/rates';
import { day, resetDatabase, run, runOk } from './helpers';

const A = 'user-a';
const B = 'user-b';
const D = (v: string | number) => new Prisma.Decimal(v);
const time = (ymd: string) => day(ymd).getTime();

// 1 USD buys 0.9 EUR on Mon Jan 5 2026 and 0.8 EUR from Wed Jan 7.
// Jan 6 has no rate, to test filling gaps. JPY has rates only on Jan 5.
const table = buildRateTable([
  { code: 'EUR', date: day('2026-01-05'), rate: D('0.9') },
  { code: 'EUR', date: day('2026-01-07'), rate: D('0.8') },
  { code: 'JPY', date: day('2026-01-05'), rate: D('150') },
]);

describe('rates and conversion maths', () => {
  it('the dollar is always 1', () => {
    expect(rateOn(table, 'USD', time('2020-01-01'))?.toString()).toBe('1');
  });

  it('uses the nearest earlier day when a day has no rate', () => {
    expect(rateOn(table, 'EUR', time('2026-01-06'))?.toString()).toBe('0.9');
    expect(rateOn(table, 'EUR', time('2026-01-10'))?.toString()).toBe('0.8'); // a weekend
  });

  it('has no rate before the first one, for an unknown currency, or when too old', () => {
    expect(rateOn(table, 'EUR', time('2026-01-04'))).toBeNull();
    expect(rateOn(table, 'RUB', time('2026-01-07'))).toBeNull();
    expect(rateOn(table, 'JPY', time('2026-02-15'))).toBeNull();
  });

  it('does not change an amount in the same currency, even without rates', () => {
    expect(convert(D('12.34'), 'RUB', 'RUB', time('2026-01-07'), table)?.toString()).toBe('12.34');
  });

  it('converts to and from the dollar', () => {
    expect(convert(D('100'), 'USD', 'EUR', time('2026-01-05'), table)?.toString()).toBe('90');
    expect(convert(D('90'), 'EUR', 'USD', time('2026-01-05'), table)?.toString()).toBe('100');
  });

  it('converts between two other currencies through the dollar', () => {
    // 150 JPY = 1 USD = 0.9 EUR
    expect(convert(D('150'), 'JPY', 'EUR', time('2026-01-05'), table)?.toString()).toBe('0.9');
  });

  it('uses the rate of the day it is asked for', () => {
    expect(convert(D('100'), 'USD', 'EUR', time('2026-01-05'), table)?.toString()).toBe('90');
    expect(convert(D('100'), 'USD', 'EUR', time('2026-01-07'), table)?.toString()).toBe('80');
  });

  it('is exact and rounds to 8 decimal places', () => {
    // 1 / 3 does not end; 0.1 EUR at 0.9 gives a repeating decimal
    const third = buildRateTable([{ code: 'EUR', date: day('2026-01-05'), rate: D('3') }]);
    expect(convert(D('1'), 'USD', 'EUR', time('2026-01-05'), third)?.toString()).toBe('3');
    expect(convert(D('1'), 'EUR', 'USD', time('2026-01-05'), third)?.toString()).toBe('0.33333333');
    // No floating point error: 0.1 + 0.2 stays 0.3 after converting at rate 1
    const one = buildRateTable([{ code: 'EUR', date: day('2026-01-05'), rate: D('1') }]);
    const sum = convert(D('0.1'), 'EUR', 'USD', time('2026-01-05'), one)!
      .plus(convert(D('0.2'), 'EUR', 'USD', time('2026-01-05'), one)!);
    expect(sum.toString()).toBe('0.3');
  });

  it('reports a missing rate as null, not zero', () => {
    expect(convert(D('5'), 'RUB', 'USD', time('2026-01-07'), table)).toBeNull();
    expect(convert(D('5'), 'USD', 'RUB', time('2026-01-07'), table)).toBeNull();
    expect(convert(D('5'), 'EUR', 'USD', time('2026-01-01'), table)).toBeNull();
  });
});

// A fake rate service. It records every request.
function fakeSource(days: Record<string, Record<string, string>>) {
  const requests: [string, string][] = [];
  setRateSource(async (from, to) => {
    requests.push([from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)]);
    const result: DailyRates[] = [];
    for (const [date, rates] of Object.entries(days)) {
      const d = day(date);
      if (d >= from && d <= to) result.push({ date: d, rates });
    }
    return result;
  });
  return requests;
}

beforeEach(resetDatabase);

describe('fetching and storing rates', () => {
  it('stores the rates of currencies the app has, and skips the rest', async () => {
    fakeSource({
      '2026-01-05': { EUR: '0.9', SEK: '10' }, // SEK is not in the test currencies
      '2026-01-06': { EUR: '0.91' },
    });
    await ensureRates(day('2026-01-05'), day('2026-01-06'));
    const rows = await prisma.exchangeRate.findMany({ orderBy: { date: 'asc' } });
    expect(rows.map((r) => [r.date.toISOString().slice(0, 10), r.rate.toString()])).toEqual([
      ['2026-01-05', '0.9'],
      ['2026-01-06', '0.91'],
    ]);
  });

  it('does not store a day twice', async () => {
    fakeSource({ '2026-01-05': { EUR: '0.9' } });
    await ensureRates(day('2026-01-05'), day('2026-01-05'));
    await ensureRates(day('2026-01-01'), day('2026-01-05')); // asks again for overlapping days
    expect(await prisma.exchangeRate.count()).toBe(1);
    await expect(
      prisma.exchangeRate.create({ data: { date: day('2026-01-05'), currencyId: 2, rate: D('1') } }),
    ).rejects.toThrow();
  });

  it('fetches older days when history goes further back', async () => {
    const requests = fakeSource({
      '2025-12-01': { EUR: '0.95' },
      '2026-01-05': { EUR: '0.9' },
    });
    await ensureRates(day('2026-01-05'), day('2026-01-05'));
    await ensureRates(day('2025-12-01'), day('2026-01-05'));
    expect(requests[1]).toEqual(['2025-12-01', '2026-01-05']);
    expect(await prisma.exchangeRate.count()).toBe(2);
  });

  it('keeps stored rates when the service fails', async () => {
    fakeSource({ '2026-01-05': { EUR: '0.9' } });
    await ensureRates(day('2026-01-05'), day('2026-01-05'));
    setRateSource(async () => {
      throw new Error('down');
    });
    await expect(ensureRates(day('2026-01-05'), day('2026-02-01'))).rejects.toThrow('down');
    expect(await prisma.exchangeRate.count()).toBe(1);
  });
});

const SET = `mutation($id: Int!) { setDisplayCurrency(currencyId: $id) { displayCurrency { code } } }`;

describe('display currency', () => {
  it('is dollars until chosen, then saved on the account', async () => {
    const before = await runOk(A, '{ me { displayCurrency { code } } }');
    expect(before.me.displayCurrency).toBeNull();

    const set = await runOk(A, SET, { id: 2 });
    expect(set.setDisplayCurrency.displayCurrency.code).toBe('EUR');
    // A new request (as after reloading or signing in again) still sees it
    const after = await runOk(A, '{ me { displayCurrency { code } } }');
    expect(after.me.displayCurrency.code).toBe('EUR');
  });

  it("does not change another user's setting", async () => {
    await runOk(A, SET, { id: 2 });
    const b = await runOk(B, '{ me { displayCurrency { code } } }');
    expect(b.me.displayCurrency).toBeNull();
  });

  it('rejects an unknown currency and a signed-out user', async () => {
    const bad = await run(A, SET, { id: 99 });
    expect(bad.errors?.[0].message).toContain('valid currency');
    const out = await run(null, SET, { id: 2 });
    expect(out.errors?.[0].extensions?.code).toBe('UNAUTHENTICATED');
  });
});

const ADD = `mutation($data: AssetCreateInput!) { addAsset(data: $data) { id } }`;
const ADD_DEBT = `mutation($data: LiabilityCreateInput!) { addLiability(data: $data) { id } }`;
const BALANCE = `mutation($id: String!, $value: Decimal!, $date: DateTime!) {
  updateAssetBalance(id: $id, value: $value, date: $date) { id }
}`;
const HISTORY = `query($from: DateTime!, $to: DateTime!) {
  history(scale: DAY, from: $from, to: $to) {
    currency excluded ratesError points { date asset liability networth }
  }
}`;

const item = (over: Record<string, unknown>) => ({
  name: 'Item',
  typeId: 1,
  value: '100',
  currencyId: 1,
  acquiredAt: '2026-01-05T00:00:00.000Z',
  ...over,
});

describe('totals in the display currency', () => {
  it('adds items in two currencies, today and on a past date', async () => {
    // Rates (units per dollar): EUR 0.9 on Jan 5, 0.8 on Jan 7
    await prisma.exchangeRate.createMany({
      data: [
        { date: day('2026-01-05'), currencyId: 2, rate: D('0.9') },
        { date: day('2026-01-07'), currencyId: 2, rate: D('0.8') },
      ],
    });
    // 100 USD, and 80 EUR
    await runOk(A, ADD, { data: item({ name: 'Dollars', value: '100' }) });
    await runOk(A, ADD, { data: item({ name: 'Euros', value: '80', currencyId: 2 }) });

    // Shown in dollars: Jan 5 80 EUR = 88.888... USD, Jan 7 80 EUR = 100 USD
    const usd = await runOk(A, HISTORY, {
      from: '2026-01-05T00:00:00.000Z',
      to: '2026-01-07T00:00:00.000Z',
    });
    expect(usd.history.currency).toBe('USD');
    expect(usd.history.points.map((p: { asset: string }) => p.asset)).toEqual([
      '188.88888889',
      '188.88888889', // Jan 6 uses the Jan 5 rate
      '200',
    ]);

    // Shown in euros: Jan 5 100 USD = 90 EUR, Jan 7 100 USD = 80 EUR
    await runOk(A, SET, { id: 2 });
    const eur = await runOk(A, HISTORY, {
      from: '2026-01-05T00:00:00.000Z',
      to: '2026-01-07T00:00:00.000Z',
    });
    expect(eur.history.currency).toBe('EUR');
    expect(eur.history.points.map((p: { asset: string }) => p.asset)).toEqual(['170', '170', '160']);
  });

  it('subtracts liabilities in another currency', async () => {
    await prisma.exchangeRate.create({
      data: { date: day('2026-01-05'), currencyId: 2, rate: D('0.5') },
    });
    await runOk(A, ADD, { data: item({ value: '1000' }) });
    await runOk(A, ADD_DEBT, { data: item({ name: 'Debt', value: '100', currencyId: 2 }) });
    const data = await runOk(A, HISTORY, {
      from: '2026-01-05T00:00:00.000Z',
      to: '2026-01-05T00:00:00.000Z',
    });
    expect(data.history.points[0]).toMatchObject({
      asset: '1000',
      liability: '200', // 100 EUR at 0.5 EUR per dollar
      networth: '800',
    });
  });

  it("uses each balance's own value but the rate of the day it is counted on", async () => {
    await prisma.exchangeRate.createMany({
      data: [
        { date: day('2026-01-05'), currencyId: 2, rate: D('1') },
        { date: day('2026-01-07'), currencyId: 2, rate: D('2') },
      ],
    });
    const id = (await runOk(A, ADD, { data: item({ value: '100', currencyId: 2 }) })).addAsset.id;
    await runOk(A, BALANCE, { id, value: '300', date: '2026-01-07T00:00:00.000Z' });
    const data = await runOk(A, HISTORY, {
      from: '2026-01-05T00:00:00.000Z',
      to: '2026-01-07T00:00:00.000Z',
    });
    expect(data.history.points.map((p: { asset: string }) => p.asset)).toEqual(['100', '100', '150']);
  });

  it('leaves out items with no rate, and says which', async () => {
    // No rates stored and the service is down
    await runOk(A, ADD, { data: item({ name: 'Dollars', value: '100' }) });
    await runOk(A, ADD, { data: item({ name: 'Euros', value: '80', currencyId: 2 }) });
    const data = await runOk(A, HISTORY, {
      from: '2026-01-05T00:00:00.000Z',
      to: '2026-01-05T00:00:00.000Z',
    });
    expect(data.history.points[0].asset).toBe('100');
    expect(data.history.excluded).toEqual(['Euros']);
    expect(data.history.ratesError).toContain('could not be updated');
  });

  it('fetches missing rates by itself', async () => {
    fakeSource({ '2026-01-05': { EUR: '0.8' } });
    await runOk(A, ADD, { data: item({ value: '80', currencyId: 2 }) });
    const data = await runOk(A, HISTORY, {
      from: '2026-01-05T00:00:00.000Z',
      to: '2026-01-05T00:00:00.000Z',
    });
    expect(data.history.points[0].asset).toBe('100');
    expect(data.history.excluded).toEqual([]);
    expect(data.history.ratesError).toBeNull();
  });

  it('summary gives today in the display currency', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await prisma.exchangeRate.create({
      data: { date: day(today), currencyId: 2, rate: D('0.5') },
    });
    await runOk(A, ADD, { data: item({ value: '100', acquiredAt: `${today}T00:00:00.000Z` }) });
    await runOk(A, SET, { id: 2 });
    const data = await runOk(A, '{ summary { currency points { asset liability networth } } }');
    expect(data.summary.currency).toBe('EUR');
    expect(data.summary.points).toEqual([{ asset: '50', liability: '0', networth: '50' }]);
  });
});
