import { defineConfig } from "drizzle-kit";

// npm run db:generate compares src/db/schema.ts with the last SQL file in drizzle/ and writes the next one.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: "data/job-hunt.db" },
});
