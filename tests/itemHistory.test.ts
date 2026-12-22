import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import prisma from '../lib/prisma';
import { day, resetDatabase, run, runOk } from './helpers';

const A = 'user-a';
const B = 'user-b';

const QUERY = `query($kind: ItemKind!, $id: String!) {
  itemHistory(kind: $kind, id: $id) {
    name currency displayCurrency ratesError
    points { date value converted }
  }
}`;
const ADD = `mutation($data: AssetCreateInput!) { addAsset(data: $data) { id } }`;
const ADD_DEBT = `mutation($data: LiabilityCreateInput!) { addLiability(data: $data) { id } }`;
const BALANCE = `mutation($id: String!, $value: Decimal!, $date: DateTime!) {
  updateAssetBalance(id: $id, value: $value, date: $date) { id }
}`;
const item = (over: Record<string, unknown> = {}) => ({
  name: 'Savings', typeId: 1, value: '100', currencyId: 1,
  acquiredAt: '2026-01-05T00:00:00.000Z', ...over,
});

beforeEach(resetDatabase);

describe('item history', () => {
  it('lists every balance in date order', async () => {
    const id = (await runOk(A, ADD, { data: item() })).addAsset.id;
    // entered out of order on purpose
    await runOk(A, BALANCE, { id, value: '300', date: '2026-03-01T00:00:00.000Z' });
    await runOk(A, BALANCE, { id, value: '200', date: '2026-02-01T00:00:00.000Z' });
    const data = await runOk(A, QUERY, { kind: 'ASSET', id });
    expect(data.itemHistory.name).toBe('Savings');
    expect(data.itemHistory.currency).toBe('USD');
    expect(
      data.itemHistory.points.map((p: { date: string; value: string }) => [p.date.slice(0, 10), p.value]),
    ).toEqual([['2026-01-05', '100'], ['2026-02-01', '200'], ['2026-03-01', '300']]);
  });

  it('works for liabilities, with the amount owed as a positive number', async () => {
    const id = (await runOk(A, ADD_DEBT, { data: item({ name: 'Car loan', value: '5000' }) })).addLiability.id;
    const data = await runOk(A, QUERY, { kind: 'LIABILITY', id });
    expect(data.itemHistory.points[0].value).toBe('5000');
  });

  it('does not convert when the item is in the display currency', async () => {
    const id = (await runOk(A, ADD, { data: item({ value: '12.5' }) })).addAsset.id;
    const data = await runOk(A, QUERY, { kind: 'ASSET', id });
    expect(data.itemHistory.displayCurrency).toBe('USD');
    expect(data.itemHistory.points[0].converted).toBe('12.5');
    expect(data.itemHistory.ratesError).toBeNull();
  });

  it("refuses signed-out users and never shows another user's item", async () => {
    const id = (await runOk(A, ADD, { data: item() })).addAsset.id;
    const signedOut = await run(null, QUERY, { kind: 'ASSET', id });
    expect(signedOut.errors?.[0].extensions?.code).toBe('UNAUTHENTICATED');
    const other = await run(B, QUERY, { kind: 'ASSET', id });
    expect(other.errors?.[0].extensions?.code).toBe('NOT_FOUND');
    // an asset's ID does not work as a liability's
    const wrongKind = await run(A, QUERY, { kind: 'LIABILITY', id });
    expect(wrongKind.errors?.[0].extensions?.code).toBe('NOT_FOUND');
  });

  it("converts each balance with the rate of its own day, and leaves out a day with no rate", async () => {
    // EUR: 0.5 per dollar on Jan 5, 0.25 on Feb 1. Nothing at all before Jan 5.
    await prisma.exchangeRate.createMany({
      data: [
        { date: day('2026-01-05'), currencyId: 2, rate: new Prisma.Decimal('0.5') },
        { date: day('2026-02-01'), currencyId: 2, rate: new Prisma.Decimal('0.25') },
      ],
    });
    const id = (await runOk(A, ADD, { data: item({ currencyId: 2, value: '10', acquiredAt: '2025-06-01T00:00:00.000Z' }) })).addAsset.id;
    await runOk(A, BALANCE, { id, value: '10', date: '2026-01-05T00:00:00.000Z' });
    await runOk(A, BALANCE, { id, value: '10', date: '2026-02-01T00:00:00.000Z' });
    const data = await runOk(A, QUERY, { kind: 'ASSET', id });
    const points = data.itemHistory.points as { date: string; value: string; converted: string | null }[];
    expect(points.map((p) => [p.date.slice(0, 10), p.value, p.converted])).toEqual([
      ['2025-06-01', '10', null], // months before the first rate: no rate, not zero
      ['2026-01-05', '10', '20'], // 10 EUR at 0.5 EUR per dollar
      ['2026-02-01', '10', '40'], // the same 10 EUR is worth more dollars at 0.25
    ]);
    expect(data.itemHistory.ratesError).toContain('could not be updated');
  });
});
