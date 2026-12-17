import type { CombinedError } from 'urql';

export type Kind = 'asset' | 'liability';

export interface Item {
  id: string;
  name: string;
  value: string; // exact decimal, sent as text
  notes: string | null;
  acquiredAt: string; // ISO date-time at midnight UTC
  balanceDate: string; // date of the latest balance
  currency: { id: number; code: string };
  category: { id: number; name: string };
}

export const kindLabel = (kind: Kind) =>
  kind === 'asset' ? 'asset' : 'liability';

// The fields every item list asks for. "category" is the asset or liability type.
export const ITEM_FIELDS = (kind: Kind) => `
  id name value notes acquiredAt balanceDate
  currency { id code }
  category: ${kind === 'asset' ? 'assetType' : 'liabilityType'} { id name }
`;

// Dates are whole days stored at midnight UTC, so show them in UTC too
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

// Today in the user's own time zone, as YYYY-MM-DD (the format of a date input)
export function todayYmd(): string {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

export const ymdToIso = (ymd: string) => `${ymd}T00:00:00.000Z`;
export const isoToYmd = (iso: string) => iso.slice(0, 10);

export function formatMoney(value: string | number, code: string): string {
  const amount = Number(value);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString('en-US')} ${code}`;
  }
}

// A readable message for a failed request
export function errorMessage(error: CombinedError): string {
  const first = error.graphQLErrors[0];
  if (first) return first.message;
  return 'Could not reach the server. Check your connection and try again.';
}
