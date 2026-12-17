import { loadEnv } from 'vite';

// The tests run against their own PostgreSQL database, never the development one.
// Set TEST_DATABASE_URL, or leave it out and the name of your DATABASE_URL
// database plus "_test" is used (for example "networthy_test").
export function getTestDatabaseUrl(): string {
  const env = { ...loadEnv('test', process.cwd(), ''), ...process.env };
  let url = env.TEST_DATABASE_URL;

  if (!url) {
    if (!env.DATABASE_URL) {
      throw new Error(
        'Set TEST_DATABASE_URL (or DATABASE_URL, to derive a "_test" database from it).',
      );
    }
    const derived = new URL(env.DATABASE_URL);
    derived.pathname = `${derived.pathname}_test`;
    url = derived.toString();
  }

  const name = new URL(url).pathname.replace(/^\//, '');
  if (!name.endsWith('_test')) {
    // The tests delete all data in this database
    throw new Error(
      `Refusing to run: the test database name must end with "_test" (got "${name}").`,
    );
  }
  return url;
}
