import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import prisma from '../lib/prisma';
import { isEmailAllowed, parseAllowlist } from '../lib/allowlist';
import { authOptions } from '../lib/auth';
import { resetDatabase, run, runOk } from './helpers';

const SIGNUP = `mutation($email: String!) {
  signup(data: { name: "New", email: $email, password: "pw-for-test" }) { email }
}`;

describe('reading the list', () => {
  it('ignores spaces, capitals, blank entries and different separators', () => {
    expect(parseAllowlist(' A@x.com, b@X.com ;; \n c@x.com ,')).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
    ]);
    expect(parseAllowlist(undefined)).toEqual([]);
    expect(parseAllowlist('   ')).toEqual([]);
  });
});

describe('who is allowed', () => {
  it('allows an email on the list, whatever its capitals', () => {
    expect(isEmailAllowed('me@x.com', 'me@x.com,you@x.com', true)).toBe(true);
    expect(isEmailAllowed(' ME@X.com ', 'me@x.com', true)).toBe(true);
  });

  it('refuses an email that is not on the list, or has no email', () => {
    expect(isEmailAllowed('stranger@x.com', 'me@x.com', true)).toBe(false);
    expect(isEmailAllowed('me@x.com.evil.com', 'me@x.com', true)).toBe(false);
    expect(isEmailAllowed(null, 'me@x.com', true)).toBe(false);
    expect(isEmailAllowed('', 'me@x.com', false)).toBe(false);
  });

  it('with an empty list, allows everyone in development and nobody in production', () => {
    expect(isEmailAllowed('anyone@x.com', '', false)).toBe(true);
    expect(isEmailAllowed('anyone@x.com', undefined, false)).toBe(true);
    expect(isEmailAllowed('anyone@x.com', '', true)).toBe(false);
    expect(isEmailAllowed('anyone@x.com', undefined, true)).toBe(false);
  });
});

describe('sign-up and sign-in use the list', () => {
  const original = process.env.ALLOWED_EMAILS;
  beforeEach(resetDatabase);
  afterEach(() => {
    if (original === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = original;
  });

  it('lets an allowed email sign up, and creates the account', async () => {
    process.env.ALLOWED_EMAILS = 'friend@x.com, other@x.com';
    const data = await runOk(null, SIGNUP, { email: 'Friend@x.com' });
    expect(data.signup.email).toBe('Friend@x.com');
    expect(await prisma.user.count({ where: { email: 'Friend@x.com' } })).toBe(1);
  });

  it('refuses any other email, and creates nothing', async () => {
    process.env.ALLOWED_EMAILS = 'friend@x.com';
    const before = await prisma.user.count();
    const result = await run(null, SIGNUP, { email: 'stranger@x.com' });
    expect(result.errors?.[0].message).toContain('invitation only');
    expect(result.errors?.[0].extensions?.code).toBe('FORBIDDEN');
    expect(await prisma.user.count()).toBe(before);
  });

  it('allows everyone when the list is empty outside production', async () => {
    delete process.env.ALLOWED_EMAILS;
    await runOk(null, SIGNUP, { email: 'anyone@x.com' });
    expect(await prisma.user.count({ where: { email: 'anyone@x.com' } })).toBe(1);
  });

  it('applies to sign-in too, for passwords and for Google', async () => {
    process.env.ALLOWED_EMAILS = 'friend@x.com';
    const signIn = authOptions.callbacks!.signIn!;
    const args = (email: string) =>
      ({ user: { id: '1', email }, account: null }) as Parameters<typeof signIn>[0];
    expect(await signIn(args('friend@x.com'))).toBe(true);
    expect(await signIn(args('stranger@x.com'))).toBe(false);
    // Someone removed from the list loses access
    process.env.ALLOWED_EMAILS = 'other@x.com';
    expect(await signIn(args('friend@x.com'))).toBe(false);
  });
});
