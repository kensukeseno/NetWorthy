import { PrismaClient, Prisma } from '@prisma/client';

const prisma = new PrismaClient();

// Test account: test@test.com, password "test"
const userData: Prisma.UserCreateInput = {
  id: 'test',
  name: 'test',
  password: '$2b$10$BkGl7SRrUYVxv7G51w89x.YklN1zNhfIrcQTY.DtkUHc7RERuM9Se',
  email: 'test@test.com',
};

const assetTypeData: Prisma.AssetTypeCreateInput[] = [
  { name: 'cash' },
  { name: 'bank_account' },
  { name: 'stock' },
  { name: 'real_estate' },
];

const liabilityTypeData: Prisma.LiabilityTypeCreateInput[] = [
  { name: 'student_loan' },
  { name: 'mortgage' },
  { name: 'auto_loan' },
];

const currencyData: Prisma.CurrencyCreateInput[] = [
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

// Demo items. Each one has a balance on the 1st of every month for the last
// three years, moving in a straight line from `start` to `current`.
// The last balance is the item's current value, and the first one is its date acquired.
const MONTHS_OF_HISTORY = 36;

interface DemoItem {
  id: string;
  name: string;
  typeId: number;
  start: number;
  current: number;
}

const demoAssets: DemoItem[] = [
  { id: '1', name: 'TD chequing', typeId: 2, start: 4500, current: 5000 },
  { id: '2', name: 'S&P500', typeId: 3, start: 3500, current: 4400 },
  { id: '3', name: 'Cash', typeId: 1, start: 300, current: 500 },
];

const demoLiabilities: DemoItem[] = [
  { id: '1', name: 'Alberta Student Aid', typeId: 1, start: 20000, current: 14000 },
  { id: '2', name: 'House in Calgary', typeId: 2, start: 900000, current: 850000 },
  { id: '3', name: 'Tesla', typeId: 3, start: 80000, current: 70000 },
];

// The first day of the month, `monthsBack` months ago, as midnight UTC
function firstOfMonth(monthsBack: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
}

function historyOf(item: DemoItem) {
  return Array.from({ length: MONTHS_OF_HISTORY + 1 }, (_, k) => ({
    timestamp: firstOfMonth(MONTHS_OF_HISTORY - k),
    value: Math.round(
      item.start + ((item.current - item.start) * k) / MONTHS_OF_HISTORY,
    ),
  }));
}

export async function main() {
  for (const c of currencyData) {
    await prisma.currency.create({ data: c });
  }
  await prisma.user.create({ data: userData });
  for (const a of assetTypeData) {
    await prisma.assetType.create({ data: a });
  }
  for (const l of liabilityTypeData) {
    await prisma.liabilityType.create({ data: l });
  }

  for (const item of demoAssets) {
    const history = historyOf(item);
    await prisma.asset.create({
      data: {
        id: item.id,
        user: { connect: { id: 'test' } },
        name: item.name,
        assetType: { connect: { id: item.typeId } },
        value: item.current,
        currency: { connect: { id: 1 } }, // USD
        acquiredAt: history[0].timestamp,
        createdAt: history[0].timestamp,
        updatedAt: history[history.length - 1].timestamp,
        assetHistory: { create: history },
      },
    });
  }

  for (const item of demoLiabilities) {
    const history = historyOf(item);
    await prisma.liability.create({
      data: {
        id: item.id,
        user: { connect: { id: 'test' } },
        name: item.name,
        liabilityType: { connect: { id: item.typeId } },
        value: item.current,
        currency: { connect: { id: 1 } }, // USD
        acquiredAt: history[0].timestamp,
        createdAt: history[0].timestamp,
        updatedAt: history[history.length - 1].timestamp,
        liabilityHistory: { create: history },
      },
    });
  }
}

main().finally(() => prisma.$disconnect());
