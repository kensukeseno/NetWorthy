import { createHash, randomBytes } from 'crypto';

// Password reset tokens are random, and only their hash is stored,
// so a copy of the database cannot be used to reset passwords.

export function createResetToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
