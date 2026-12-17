import { defineConfig } from 'vitest/config';
import { getTestDatabaseUrl } from './tests/testDatabase';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    // The app code reads DATABASE_URL, so point it at the test database
    env: {
      DATABASE_URL: getTestDatabaseUrl(),
      NODE_ENV: 'test',
    },
    // All tests share one database, so run the test files one after another
    fileParallelism: false,
    // Load graphql and its plugins the same way, or two copies of graphql get used
    server: { deps: { inline: [/graphql/, /@pothos/] } },
    testTimeout: 20000,
  },
});
