import { Prisma } from '@prisma/client';

// Data every installation needs, with or without the demo account:
// the currencies and the categories of assets and liabilities.
// The order matters: items refer to categories by their position (1, 2, 3...).

export const assetTypeData: Prisma.AssetTypeCreateInput[] = [
  { name: 'cash' },
  { name: 'bank_account' },
  { name: 'stock' },
  { name: 'real_estate' },
];

export const liabilityTypeData: Prisma.LiabilityTypeCreateInput[] = [
  { name: 'student_loan' },
  { name: 'mortgage' },
  { name: 'auto_loan' },
  { name: 'personal_loan' },
];

export const currencyData: Prisma.CurrencyCreateInput[] = [
  { code: 'USD', country: 'us' },
  { code: 'EUR', country: 'eu' },
  { code: 'JPY', country: 'jp' },
  { code: 'GBP', country: 'gb' },
  { code: 'AUD', country: 'au' },
  { code: 'CAD', country: 'ca' },
  { code: 'CHF', country: 'ch' },
  { code: 'CNY', country: 'cn' },
  { code: 'HKD', country: 'hk' },
  { code: 'NZD', country: 'nz' },
  { code: 'SEK', country: 'se' },
  { code: 'KRW', country: 'kr' },
  { code: 'SGD', country: 'sg' },
  { code: 'NOK', country: 'no' },
  { code: 'MXN', country: 'mx' },
  { code: 'INR', country: 'in' },
  { code: 'RUB', country: 'ru' },
  { code: 'ZAR', country: 'za' },
  { code: 'BRL', country: 'br' },
  { code: 'TRY', country: 'tr' },
];
