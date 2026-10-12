import { configDefaults, defineConfig } from "vitest/config";

/**
 * The DEFAULT config - what a bare `npx vitest` or `npx vitest run <path>` uses.
 *
 * It must never run the integration tests. Those talk to a real database, and
 * their safety guard (src/__tests__/setup.ts: loads .env.test, refuses any
 * DATABASE_URL without "ecocharge_test") is only attached by
 * vitest.integration.config.mts. A direct `npx vitest run src/__tests__` skips
 * that guard and falls back to the developer's `.env`, which points at the LIVE
 * database. That is exactly what happened on 2026-10-12: a run through an SSH
 * forward wrote four test kiosks, 40 users, 12 deposits and 30 credit entries
 * into production, and the admin console showed them as alerts.
 *
 * Excluding the folder here turns that mistake into "No test files found",
 * which is harmless. Integration tests: `npm run test:integration`.
 */
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/__tests__/**"],
  },
});
