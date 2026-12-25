/**
 * Brings the database up to date. npm run dev runs this first, then starts both programs,
 * so the two never try to change the tables at the same time.
 */
import { applyMigrations, DB_FILE, openDb } from "./client";

applyMigrations(openDb());
console.log(`[db] up to date: ${DB_FILE}`);
