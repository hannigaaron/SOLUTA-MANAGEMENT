import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";

export default async function setup() {
  const pool = new Pool({ connectionString: "postgres://soluta:soluta@localhost:5432/soluta_test" });
  await pool.query("drop schema if exists public cascade; create schema public;");
  await pool.query("drop schema if exists drizzle cascade;");
  await migrate(drizzle(pool), { migrationsFolder: path.resolve(import.meta.dirname, "../drizzle") });
  await pool.end();
}
