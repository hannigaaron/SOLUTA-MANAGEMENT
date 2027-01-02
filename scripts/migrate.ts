import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local", override: false });
const { runMigrations } = await import("../src/db/migrate");
const { pool } = await import("../src/db/index");
await runMigrations();
console.log("Migrationen angewendet.");
await pool.end();
