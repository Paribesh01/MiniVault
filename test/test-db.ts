// Tests use their own database, so they never touch your dev data.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://minivault:minivault@localhost:5433/minivault_test";
