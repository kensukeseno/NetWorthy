import { createRemoteJWKSet, jwtVerify } from 'jose';

// Jobs run by Cloud Scheduler call the app over the internet, so the app must be
// sure the caller really is the scheduler. Cloud Scheduler signs each request with a
// Google identity token for its own service account. We check Google's signature,
// that the token was made for this app, and that it belongs to the expected account.
//
// Needs CRON_SERVICE_ACCOUNT (the scheduler's account email) and NEXTAUTH_URL (this
// app's address). If either is missing, every request is refused.

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/oauth2/v3/certs'),
);

export type TokenChecker = (
  token: string,
  audience: string,
) => Promise<{ email?: string; email_verified?: boolean }>;

const checkWithGoogle: TokenChecker = async (token, audience) => {
  const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience,
  });
  return payload as { email?: string; email_verified?: boolean };
};

export async function isScheduler(
  authorization: string | null,
  check: TokenChecker = checkWithGoogle,
): Promise<boolean> {
  const expectedAccount = process.env.CRON_SERVICE_ACCOUNT;
  const audience = process.env.NEXTAUTH_URL;
  if (!expectedAccount || !audience) return false;
  const match = /^Bearer (.+)$/.exec(authorization ?? '');
  if (!match) return false;
  try {
    const payload = await check(match[1], audience);
    return (
      payload.email_verified === true &&
      payload.email?.toLowerCase() === expectedAccount.toLowerCase()
    );
  } catch {
    return false; // bad signature, expired, wrong audience...
  }
}
