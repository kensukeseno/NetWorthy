import { beforeEach, describe, expect, it } from 'vitest';
import prisma from '../lib/prisma';
import { day, resetDatabase, run, runOk } from './helpers';

const A = 'user-a';
const B = 'user-b';

const ADD_ASSET = `mutation($data: AssetCreateInput!) {
  addAsset(data: $data) { id name value acquiredAt balanceDate notes }
}`;
const ADD_LIABILITY = `mutation($data: LiabilityCreateInput!) {
  addLiability(data: $data) { id name value acquiredAt balanceDate }
}`;
const BALANCE = `mutation($id: String!, $value: Decimal!, $date: DateTime!) {
  updateAssetBalance(id: $id, value: $value, date: $date) { id value balanceDate }
}`;
const LIABILITY_BALANCE = `mutation($id: String!, $value: Decimal!, $date: DateTime!) {
  updateLiabilityBalance(id: $id, value: $value, date: $date) { id value balanceDate }
}`;
const EDIT_ASSET = `mutation($id: String!, $data: ItemUpdateInput!) {
  updateAsset(id: $id, data: $data) { id name value acquiredAt notes }
}`;
const EDIT_LIABILITY = `mutation($id: String!, $data: ItemUpdateInput!) {
  updateLiability(id: $id, data: $data) { id name acquiredAt }
}`;
const DELETE_ASSET = `mutation($id: String!) { deleteAsset(id: $id) { id name } }`;
const DELETE_LIABILITY = `mutation($id: String!) { deleteLiability(id: $id) { id name } }`;

const assetInput = (over: Record<string, unknown> = {}) => ({
  name: 'Savings',
  typeId: 1,
  value: '1000',
  currencyId: 1,
  acquiredAt: '2026-01-10T00:00:00.000Z',
  ...over,
});
const liabilityInput = (over: Record<string, unknown> = {}) => ({
  name: 'Car loan',
  typeId: 1,
  value: '5000',
  currencyId: 1,
  acquiredAt: '2026-01-10T00:00:00.000Z',
  ...over,
});
const detailsInput = (over: Record<string, unknown> = {}) => ({
  name: 'Savings',
  typeId: 1,
  currencyId: 1,
  acquiredAt: '2026-01-10T00:00:00.000Z',
  ...over,
});

// Create an asset as user A and return its ID
async function newAsset(over: Record<string, unknown> = {}, userId = A) {
  const data = await runOk(userId, ADD_ASSET, { data: assetInput(over) });
  return data.addAsset.id as string;
}
async function newLiability(over: Record<string, unknown> = {}, userId = A) {
  const data = await runOk(userId, ADD_LIABILITY, {
    data: liabilityInput(over),
  });
  return data.addLiability.id as string;
}

const assetPoints = (assetId: string) =>
  prisma.assetHistory.findMany({
    where: { assetId },
    orderBy: { timestamp: 'asc' },
  });
const liabilityPoints = (liabilityId: string) =>
  prisma.liabilityHistory.findMany({
    where: { liabilityId },
    orderBy: { timestamp: 'asc' },
  });

// Check that an operation failed, with the given error code and message
function expectFailure(
  result: Awaited<ReturnType<typeof run>>,
  code: string,
  message?: string,
) {
  expect(result.errors, 'expected the operation to fail').toBeDefined();
  expect(result.errors![0].extensions?.code).toBe(code);
  if (message) expect(result.errors![0].message).toContain(message);
}

beforeEach(resetDatabase);

describe('signed out', () => {
  it('rejects every query and mutation except signup', async () => {
    const asset = '{ me { id } }';
    expectFailure(await run(null, asset), 'UNAUTHENTICATED');
    expectFailure(await run(null, '{ assets { id } }'), 'UNAUTHENTICATED');
    expectFailure(await run(null, '{ currencies { id } }'), 'UNAUTHENTICATED');
    expectFailure(
      await run(
        null,
        '{ history(scale: MONTH, from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z") { points { date } } }',
      ),
      'UNAUTHENTICATED',
    );
    expectFailure(
      await run(null, ADD_ASSET, { data: assetInput() }),
      'UNAUTHENTICATED',
    );
    expectFailure(
      await run(null, DELETE_ASSET, { id: 'whatever' }),
      'UNAUTHENTICATED',
    );
  });

  it('still allows signup', async () => {
    const data = await runOk(
      null,
      `mutation { signup(data: { name: "C", email: "c@test.com", password: "pw" }) { email } }`,
    );
    expect(data.signup.email).toBe('c@test.com');
  });
});

describe('creating items', () => {
  it('writes the first balance, dated the day it was acquired', async () => {
    const id = await newAsset({ notes: '  main account  ' });

    const points = await assetPoints(id);
    expect(points).toHaveLength(1);
    expect(points[0].timestamp).toEqual(day('2026-01-10'));
    expect(points[0].value.toString()).toBe('1000');

    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.value.toString()).toBe('1000');
    expect(asset.acquiredAt).toEqual(day('2026-01-10'));
    expect(asset.userId).toBe(A);
    expect(asset.notes).toBe('main account');
  });

  it('cuts the time off the date', async () => {
    const id = await newAsset({ acquiredAt: '2026-01-10T15:30:00.000Z' });
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.acquiredAt).toEqual(day('2026-01-10'));
    expect((await assetPoints(id))[0].timestamp).toEqual(day('2026-01-10'));
  });

  it('does the same for liabilities', async () => {
    const id = await newLiability();
    const points = await liabilityPoints(id);
    expect(points).toHaveLength(1);
    expect(points[0].timestamp).toEqual(day('2026-01-10'));
    expect(points[0].value.toString()).toBe('5000');
  });

  it('rejects bad input and creates nothing', async () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ value: '-5' }, 'cannot be negative'],
      [{ value: '1e15' }, 'too large'],
      [{ name: '   ' }, 'Enter a name'],
      [{ name: 'x'.repeat(101) }, '100 characters'],
      [{ acquiredAt: '2999-01-01T00:00:00.000Z' }, 'future'],
      [{ acquiredAt: '1800-01-01T00:00:00.000Z' }, 'too far in the past'],
      [{ typeId: 99 }, 'valid category'],
      [{ currencyId: 99 }, 'valid currency'],
      [{ notes: 'x'.repeat(1001) }, '1000 characters'],
    ];
    for (const [over, message] of bad) {
      expectFailure(
        await run(A, ADD_ASSET, { data: assetInput(over) }),
        'BAD_USER_INPUT',
        message,
      );
    }
    expect(await prisma.asset.count()).toBe(0);
    expect(await prisma.assetHistory.count()).toBe(0);
  });
});

describe('balances', () => {
  it('a newer balance becomes the current value', async () => {
    const id = await newAsset();
    const data = await runOk(A, BALANCE, {
      id,
      value: '1500.25',
      date: '2026-03-01T00:00:00.000Z',
    });
    expect(data.updateAssetBalance.value).toBe('1500.25');
    expect(data.updateAssetBalance.balanceDate).toBe('2026-03-01T00:00:00.000Z');
    expect(await assetPoints(id)).toHaveLength(2);
  });

  it('a second balance on the same day replaces the first (one balance per day)', async () => {
    const id = await newAsset();
    const date = '2026-03-01T00:00:00.000Z';
    await runOk(A, BALANCE, { id, value: '1200', date });
    await runOk(A, BALANCE, { id, value: '1300', date });

    const points = await assetPoints(id);
    expect(points).toHaveLength(2); // the first balance, and one for March 1
    expect(points[1].value.toString()).toBe('1300');
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.value.toString()).toBe('1300');
  });

  it('fixing the latest balance changes the current value', async () => {
    const id = await newAsset();
    const date = '2026-03-01T00:00:00.000Z';
    await runOk(A, BALANCE, { id, value: '1200', date });
    await runOk(A, BALANCE, { id, value: '1250', date }); // correction
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.value.toString()).toBe('1250');
  });

  it('a backdated balance changes the history but not the current value', async () => {
    const id = await newAsset();
    await runOk(A, BALANCE, {
      id,
      value: '2000',
      date: '2026-06-01T00:00:00.000Z',
    });
    // A balance for April that was forgotten earlier
    const data = await runOk(A, BALANCE, {
      id,
      value: '1400',
      date: '2026-04-01T00:00:00.000Z',
    });

    expect(data.updateAssetBalance.value).toBe('2000');
    const points = await assetPoints(id);
    expect(points.map((p) => p.value.toString())).toEqual([
      '1000',
      '1400',
      '2000',
    ]);
  });

  it('fixing an old balance does not change the current value', async () => {
    const id = await newAsset();
    await runOk(A, BALANCE, { id, value: '2000', date: '2026-06-01T00:00:00.000Z' });
    await runOk(A, BALANCE, { id, value: '1111', date: '2026-01-10T00:00:00.000Z' });
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.value.toString()).toBe('2000');
    expect((await assetPoints(id))[0].value.toString()).toBe('1111');
  });

  it('rejects a balance before the date acquired, in the future, or invalid', async () => {
    const id = await newAsset();
    expectFailure(
      await run(A, BALANCE, { id, value: '5', date: '2026-01-09T00:00:00.000Z' }),
      'BAD_USER_INPUT',
      'before the date acquired',
    );
    expectFailure(
      await run(A, BALANCE, { id, value: '5', date: '2999-01-01T00:00:00.000Z' }),
      'BAD_USER_INPUT',
      'future',
    );
    expectFailure(
      await run(A, BALANCE, { id, value: '-5', date: '2026-02-01T00:00:00.000Z' }),
      'BAD_USER_INPUT',
      'negative',
    );
    expect(await assetPoints(id)).toHaveLength(1);
  });

  it('works the same way for liabilities', async () => {
    const id = await newLiability();
    await runOk(A, LIABILITY_BALANCE, { id, value: '4000', date: '2026-06-01T00:00:00.000Z' });
    await runOk(A, LIABILITY_BALANCE, { id, value: '4500', date: '2026-03-01T00:00:00.000Z' }); // backdated
    await runOk(A, LIABILITY_BALANCE, { id, value: '3900', date: '2026-06-01T00:00:00.000Z' }); // same day

    const points = await liabilityPoints(id);
    expect(points.map((p) => p.value.toString())).toEqual(['5000', '4500', '3900']);
    const liability = await prisma.liability.findUniqueOrThrow({ where: { id } });
    expect(liability.value.toString()).toBe('3900');
  });
});

describe('editing', () => {
  it('changes the details and leaves the balances alone', async () => {
    const id = await newAsset();
    await runOk(A, BALANCE, { id, value: '1300', date: '2026-03-01T00:00:00.000Z' });

    const data = await runOk(A, EDIT_ASSET, {
      id,
      data: detailsInput({ name: 'Rainy day', typeId: 2, currencyId: 2, notes: 'moved' }),
    });
    expect(data.updateAsset.name).toBe('Rainy day');
    expect(data.updateAsset.value).toBe('1300');

    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect([asset.typeId, asset.currencyId, asset.notes]).toEqual([2, 2, 'moved']);
    expect(await assetPoints(id)).toHaveLength(2);
  });

  it('moving the date acquired also moves the first balance', async () => {
    const id = await newAsset();
    await runOk(A, BALANCE, { id, value: '1300', date: '2026-03-01T00:00:00.000Z' });

    await runOk(A, EDIT_ASSET, { id, data: detailsInput({ acquiredAt: '2025-12-20T00:00:00.000Z' }) });
    expect((await assetPoints(id))[0].timestamp).toEqual(day('2025-12-20'));

    await runOk(A, EDIT_ASSET, { id, data: detailsInput({ acquiredAt: '2026-02-15T00:00:00.000Z' }) });
    expect((await assetPoints(id))[0].timestamp).toEqual(day('2026-02-15'));
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.acquiredAt).toEqual(day('2026-02-15'));
  });

  it('rejects a date acquired on or after the next balance', async () => {
    const id = await newAsset();
    await runOk(A, BALANCE, { id, value: '1300', date: '2026-03-01T00:00:00.000Z' });
    expectFailure(
      await run(A, EDIT_ASSET, { id, data: detailsInput({ acquiredAt: '2026-03-01T00:00:00.000Z' }) }),
      'BAD_USER_INPUT',
      'before your next balance',
    );
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id } });
    expect(asset.acquiredAt).toEqual(day('2026-01-10'));
  });

  it('rejects an unknown category or currency', async () => {
    const id = await newAsset();
    expectFailure(
      await run(A, EDIT_ASSET, { id, data: detailsInput({ typeId: 99 }) }),
      'BAD_USER_INPUT',
      'valid category',
    );
    expectFailure(
      await run(A, EDIT_ASSET, { id, data: detailsInput({ currencyId: 99 }) }),
      'BAD_USER_INPUT',
      'valid currency',
    );
  });

  it('works for liabilities', async () => {
    const id = await newLiability();
    await runOk(A, EDIT_LIABILITY, {
      id,
      data: detailsInput({ name: 'Mortgage', acquiredAt: '2025-11-01T00:00:00.000Z' }),
    });
    expect((await liabilityPoints(id))[0].timestamp).toEqual(day('2025-11-01'));
  });
});

describe('deleting', () => {
  it('deletes the item and its history', async () => {
    const id = await newAsset();
    await runOk(A, BALANCE, { id, value: '1300', date: '2026-03-01T00:00:00.000Z' });
    expect(await prisma.assetHistory.count()).toBe(2);

    const data = await runOk(A, DELETE_ASSET, { id });
    expect(data.deleteAsset.name).toBe('Savings');
    expect(await prisma.asset.count()).toBe(0);
    expect(await prisma.assetHistory.count()).toBe(0);
  });

  it('deletes a liability and its history', async () => {
    const id = await newLiability();
    await runOk(A, DELETE_LIABILITY, { id });
    expect(await prisma.liability.count()).toBe(0);
    expect(await prisma.liabilityHistory.count()).toBe(0);
  });

  it('reports an item that does not exist', async () => {
    expectFailure(await run(A, DELETE_ASSET, { id: 'nope' }), 'NOT_FOUND');
  });
});

describe("a user cannot reach another user's items", () => {
  it('cannot update, edit or delete them, and nothing changes', async () => {
    const assetId = await newAsset({}, A);
    const liabilityId = await newLiability({}, A);

    const attempts = [
      run(B, BALANCE, { id: assetId, value: '1', date: '2026-02-01T00:00:00.000Z' }),
      run(B, EDIT_ASSET, { id: assetId, data: detailsInput({ name: 'Hacked' }) }),
      run(B, DELETE_ASSET, { id: assetId }),
      run(B, LIABILITY_BALANCE, { id: liabilityId, value: '1', date: '2026-02-01T00:00:00.000Z' }),
      run(B, EDIT_LIABILITY, { id: liabilityId, data: detailsInput({ name: 'Hacked' }) }),
      run(B, DELETE_LIABILITY, { id: liabilityId }),
    ];
    for (const result of await Promise.all(attempts)) {
      expectFailure(result, 'NOT_FOUND');
    }

    const asset = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect([asset.name, asset.value.toString()]).toEqual(['Savings', '1000']);
    expect(await assetPoints(assetId)).toHaveLength(1);
    const liability = await prisma.liability.findUniqueOrThrow({ where: { id: liabilityId } });
    expect([liability.name, liability.value.toString()]).toEqual(['Car loan', '5000']);
    expect(await liabilityPoints(liabilityId)).toHaveLength(1);
  });

  it('only sees their own items in queries', async () => {
    await newAsset({ name: 'A asset' }, A);
    await newLiability({ name: 'A debt' }, A);
    await newAsset({ name: 'B asset' }, B);

    const a = await runOk(A, '{ assets { name } liabilities { name } me { asset { name } liability { name } } }');
    expect(a.assets.map((x: { name: string }) => x.name)).toEqual(['A asset']);
    expect(a.liabilities.map((x: { name: string }) => x.name)).toEqual(['A debt']);
    expect(a.me.asset).toHaveLength(1);

    const b = await runOk(B, '{ assets { name } liabilities { name } me { asset { name } liability { name } } }');
    expect(b.assets.map((x: { name: string }) => x.name)).toEqual(['B asset']);
    expect(b.liabilities).toEqual([]);
    expect(b.me.liability).toEqual([]);
  });

  it('cannot add items for someone else, or read the password hash', async () => {
    const withUserId = await run(
      A,
      `mutation { addAsset(data: { userId: "user-b", name: "x", typeId: 1, value: "1", currencyId: 1, acquiredAt: "2026-01-10T00:00:00Z" }) { id } }`,
    );
    expect(withUserId.errors?.[0].message).toContain('userId');
    const password = await run(A, '{ me { password } }');
    expect(password.errors?.[0].message).toContain('password');
  });
});

describe('history query', () => {
  const HISTORY = `query($scale: HistoryScale!, $from: DateTime!, $to: DateTime!) {
    history(scale: $scale, from: $from, to: $to) {
      points { date asset liability networth }
    }
  }`;
  const points = (data: Record<string, any>) => // eslint-disable-line @typescript-eslint/no-explicit-any
   
    (data.history.points as { date: string; asset: string; liability: string; networth: string }[]).map((p) => [p.date.slice(0, 10), p.asset, p.liability, p.networth]);

  it('gives zeros for a user with nothing', async () => {
    const data = await runOk(A, HISTORY, {
      scale: 'MONTH',
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-03-15T00:00:00.000Z',
    });
    expect(points(data)).toEqual([
      ['2026-01-01', '0', '0', '0'],
      ['2026-02-01', '0', '0', '0'],
      ['2026-03-01', '0', '0', '0'],
      ['2026-03-15', '0', '0', '0'],
    ]);
  });

  it('totals the latest balance of every item on each date', async () => {
    const savings = await newAsset({ value: '1000', acquiredAt: '2026-01-10T00:00:00.000Z' });
    await runOk(A, BALANCE, { id: savings, value: '1500', date: '2026-03-15T00:00:00.000Z' });
    await newAsset({ name: 'Cash', value: '200', acquiredAt: '2026-02-20T00:00:00.000Z' });
    await newLiability({ value: '400', acquiredAt: '2026-02-01T00:00:00.000Z' });
    await newAsset({ name: 'Not mine' }, B);

    const data = await runOk(A, HISTORY, {
      scale: 'MONTH',
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-04-10T00:00:00.000Z',
    });
    expect(points(data)).toEqual([
      ['2026-01-01', '0', '0', '0'], // nothing exists yet
      ['2026-02-01', '1000', '400', '600'], // the liability starts on this very day
      ['2026-03-01', '1200', '400', '800'], // Cash was added Feb 20
      ['2026-04-01', '1700', '400', '1300'], // savings rose on Mar 15
      ['2026-04-10', '1700', '400', '1300'],
    ]);
  });

  it('works for a user with only assets and for a user with only liabilities', async () => {
    await newAsset({ value: '100' }, A);
    await newLiability({ value: '70' }, B);
    const range = { scale: 'MONTH', from: '2026-02-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' };
    expect(points(await runOk(A, HISTORY, range))).toEqual([['2026-02-01', '100', '0', '100']]);
    expect(points(await runOk(B, HISTORY, range))).toEqual([['2026-02-01', '0', '70', '-70']]);
  });

  it('supports yearly and daily scales', async () => {
    await newAsset({ value: '100', acquiredAt: '2025-06-01T00:00:00.000Z' });
    const yearly = await runOk(A, HISTORY, {
      scale: 'YEAR',
      from: '2024-03-10T00:00:00.000Z',
      to: '2026-03-10T00:00:00.000Z',
    });
    expect(points(yearly).map((p) => p[0])).toEqual(['2024-03-10', '2025-01-01', '2026-01-01', '2026-03-10']);
    expect(points(yearly).map((p) => p[1])).toEqual(['0', '0', '100', '100']);

    const daily = await runOk(A, HISTORY, {
      scale: 'DAY',
      from: '2026-03-01T00:00:00.000Z',
      to: '2026-03-04T00:00:00.000Z',
    });
    expect(points(daily).map((p) => p[0])).toEqual(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04']);
  });

  it('adds amounts exactly', async () => {
    await newAsset({ value: '0.1' });
    await newAsset({ name: 'Second', value: '0.2' });
    const data = await runOk(A, HISTORY, {
      scale: 'DAY',
      from: '2026-02-01T00:00:00.000Z',
      to: '2026-02-01T00:00:00.000Z',
    });
    expect(data.history.points[0].asset).toBe('0.3'); // not 0.30000000000000004
  });

  it('rejects a backwards or far too large range', async () => {
    expectFailure(
      await run(A, HISTORY, { scale: 'DAY', from: '2026-03-02T00:00:00.000Z', to: '2026-03-01T00:00:00.000Z' }),
      'BAD_USER_INPUT',
      'must not be after',
    );
    expectFailure(
      await run(A, HISTORY, { scale: 'DAY', from: '2000-01-01T00:00:00.000Z', to: '2026-01-01T00:00:00.000Z' }),
      'BAD_USER_INPUT',
      'too large',
    );
  });
});
