// Who may use the app. The hosted site can be reached by anyone on the internet,
// so only the emails in ALLOWED_EMAILS (separated by commas) may sign up or sign in.
//
// - Local development and tests: if the setting is empty, everyone is allowed.
// - Production: if the setting is empty, NOBODY is allowed. A missing setting must
//   never leave the site open.
// Emails are compared without regard to capital letters or spaces.

export const NOT_ALLOWED_MESSAGE =
  'Sign-up is by invitation only. Ask the owner to add your email address.';

export function parseAllowlist(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[,\n;]/)
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email !== '');
}

export function isEmailAllowed(
  email: string | null | undefined,
  list: string | undefined = process.env.ALLOWED_EMAILS,
  production: boolean = process.env.NODE_ENV === 'production',
): boolean {
  const allowed = parseAllowlist(list);
  if (allowed.length === 0) return !production;
  if (!email) return false;
  return allowed.includes(email.trim().toLowerCase());
}
