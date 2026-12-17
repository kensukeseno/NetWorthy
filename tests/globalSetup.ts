import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import { getTestDatabaseUrl } from './testDatabase';

// Runs once before all tests: create the test database if it does not exist,
// then build its tables from the migrations (the same way a real database is built).
export default async function setup() {
  const url = getTestDatabaseUrl();
  const dbName = new URL(url).pathname.replace(/^\//, '');

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  try {
    const found = await admin.$queryRaw<{ datname: string }[]>`
      SELECT datname FROM pg_database WHERE datname = ${dbName}`;
    if (found.length === 0) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await admin.$disconnect();
  }

  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
