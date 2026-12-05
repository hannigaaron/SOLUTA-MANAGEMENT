import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { db } from "./index";

export async function runMigrations() {
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
}
