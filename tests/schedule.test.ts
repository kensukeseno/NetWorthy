import { beforeEach, describe, expect, it } from 'vitest';
import prisma from '../lib/prisma';
import { isScheduler, type TokenChecker } from '../lib/cron';
import { setRateSource, updateRates, type DailyRates } from '../lib/rates';
import { day, resetDatabase } from './helpers';

const SCHEDULER = 'scheduler@networthy-auth.iam.gserviceaccount.com';
const URL = 'https://app.example.com';

// A stand-in for Google's token check: "good" is a valid token from the scheduler,
// "other" is valid but from a different account, anything else is invalid.
const check: TokenChecker = async (token, audience) => {
  if (audience !== URL) throw new Error('wrong audience');
  if (token === 'good') return { email: SCHEDULER, email_verified: true };
  if (token === 'other') return { email: 'someone@example.com', email_verified: true };
  if (token === 'unverified') return { email: SCHEDULER, email_verified: false };
  throw new Error('invalid token');
};
// Run the check with the given settings (undefined = not set)
const call = (
  header: string | null,
  account: string | undefined = SCHEDULER,
  url: string | undefined = URL,
) => {
  const saved = [process.env.CRON_SERVICE_ACCOUNT, process.env.NEXTAUTH_URL];
  const set = (name: string, value: string | undefined) =>
    value === undefined ? delete process.env[name] : (process.env[name] = value);
  set('CRON_SERVICE_ACCOUNT', account);
  set('NEXTAUTH_URL', url);
  return isScheduler(header, check).finally(() => {
    set('CRON_SERVICE_ACCOUNT', saved[0]);
    set('NEXTAUTH_URL', saved[1]);
  });
};
const callWith = (account: string | undefined, url: string | undefined) => {
  const saved = [process.env.CRON_SERVICE_ACCOUNT, process.env.NEXTAUTH_URL];
  const set = (name: string, value: string | undefined) =>
    value === undefined ? delete process.env[name] : (process.env[name] = value);
  set('CRON_SERVICE_ACCOUNT', account);
  set('NEXTAUTH_URL', url);
  return isScheduler('Bearer good', check).finally(() => {
    set('CRON_SERVICE_ACCOUNT', saved[0]);
    set('NEXTAUTH_URL', saved[1]);
  });
};

describe('who may start the rate update', () => {
  it('accepts a valid token from the scheduler account, whatever its capitals', async () => {
    expect(await call('Bearer good')).toBe(true);
    expect(await callWith(SCHEDULER.toUpperCase(), URL)).toBe(true);
  });

  it('refuses a missing, malformed or invalid token', async () => {
    expect(await call(null)).toBe(false);
    expect(await call('')).toBe(false);
    expect(await call('good')).toBe(false); // no "Bearer"
    expect(await call('Bearer nonsense')).toBe(false);
  });

  it("refuses another account's token, or one whose email is not verified", async () => {
    expect(await call('Bearer other')).toBe(false);
    expect(await call('Bearer unverified')).toBe(false);
  });

  it('refuses everything when the settings are missing', async () => {
    expect(await callWith(undefined, URL)).toBe(false);
    expect(await callWith('', URL)).toBe(false);
    expect(await callWith(SCHEDULER, undefined)).toBe(false);
  });

  it('refuses a token made for a different address', async () => {
    expect(await callWith(SCHEDULER, 'https://other.example.com')).toBe(false);
  });
});

beforeEach(resetDatabase);

describe('the daily rate update', () => {
  const fake = (days: Record<string, Record<string, string>>) => {
    const requests: [string, string][] = [];
    setRateSource(async (from, to) => {
      requests.push([from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)]);
      const result: DailyRates[] = [];
      for (const [date, rates] of Object.entries(days)) {
        if (day(date) >= from && day(date) <= to) result.push({ date: day(date), rates });
      }
      return result;
    });
    return requests;
  };

  it('fetches from the oldest balance of any user and stores the rates', async () => {
    await prisma.asset.create({
      data: {
        user: { connect: { id: 'user-a' } }, name: 'Old', value: 1,
        assetType: { connect: { id: 1 } }, currency: { connect: { id: 2 } },
        acquiredAt: day('2026-01-05'),
        assetHistory: { create: [{ timestamp: day('2026-01-05'), value: 1 }] },
      },
    });
    const requests = fake({ '2026-01-05': { EUR: '0.9' }, '2026-01-06': { EUR: '0.91' } });
    const result = await updateRates(new Date('2026-01-06T10:00:00Z'));
    expect(requests).toEqual([['2025-12-07', '2026-01-06']]); // oldest, with a month of buffer
    expect(result).toEqual({ before: 0, after: 2 });
  });

  it('asks again even if rates were fetched a moment ago (no waiting period)', async () => {
    fake({ '2026-01-05': { EUR: '0.9' }, '2026-01-06': { EUR: '0.91' } });
    await updateRates(new Date('2026-01-05T10:00:00Z'));
    const result = await updateRates(new Date('2026-01-06T10:00:00Z'));
    expect(result).toEqual({ before: 1, after: 2 });
  });

  it('leaves stored rates alone and reports the failure when the service is down', async () => {
    fake({ '2026-01-05': { EUR: '0.9' } });
    await updateRates(new Date('2026-01-05T10:00:00Z'));
    setRateSource(async () => {
      throw new Error('down');
    });
    await expect(updateRates(new Date('2026-01-06T10:00:00Z'))).rejects.toThrow('down');
    expect(await prisma.exchangeRate.count()).toBe(1);
  });
});
