import { describe, expect, it } from "vitest";

import { migrationEnv } from "./startup";

describe("migrations run under their own database account", () => {
  const APP = "mysql://ecocharge_app:a@127.0.0.1:13306/ecocharge";
  const MIG = "mysql://ecocharge_migrate:m@127.0.0.1:13306/ecocharge";

  it("uses MIGRATION_DATABASE_URL for the Prisma CLI when it is set", () => {
    const env = migrationEnv({ DATABASE_URL: APP, MIGRATION_DATABASE_URL: MIG });

    expect(env.DATABASE_URL).toBe(MIG);
  });

  it("falls back to DATABASE_URL, so an un-migrated host behaves exactly as before", () => {
    expect(migrationEnv({ DATABASE_URL: APP }).DATABASE_URL).toBe(APP);
  });

  it("treats a blank MIGRATION_DATABASE_URL as unset rather than as an empty URL", () => {
    // A cleared .env line must not hand Prisma an empty connection string.
    expect(migrationEnv({ DATABASE_URL: APP, MIGRATION_DATABASE_URL: "  " }).DATABASE_URL).toBe(APP);
  });

  it("does not change the running API's own environment", () => {
    // Only the child process gets the migration URL; the app's queries must
    // keep using the data-only account.
    const source = { DATABASE_URL: APP, MIGRATION_DATABASE_URL: MIG };

    migrationEnv(source);
    expect(source.DATABASE_URL).toBe(APP);
  });

  it("keeps every other variable the CLI needs", () => {
    const env = migrationEnv({ DATABASE_URL: APP, PATH: "/bin", NODE_ENV: "production" });

    expect(env.PATH).toBe("/bin");
    expect(env.NODE_ENV).toBe("production");
  });
});
