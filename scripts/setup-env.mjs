import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync, readFileSync } from "node:fs";

if (existsSync(".env.local")) {
  console.log(".env.local existiert bereits. Nichts geändert.");
  process.exit(0);
}
const example = readFileSync(".env.example", "utf8");
const env = example
  .replace(/^ENCRYPTION_KEY=.*$/m, `ENCRYPTION_KEY=${randomBytes(32).toString("base64")}`)
  .replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${randomBytes(32).toString("hex")}`)
  .replace(/^CRON_SECRET=.*$/m, `CRON_SECRET=${randomBytes(24).toString("hex")}`);
writeFileSync(".env.local", env, { mode: 0o600 });
console.log(".env.local erzeugt mit zufälligen Geheimnissen.");
