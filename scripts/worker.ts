import { config } from "dotenv";
config({ path: ".env.local" });
config();
const { processJobs } = await import("../src/server/jobs");
await import("../src/server/automations/engine");
console.log("[worker] gestartet");
for (;;) {
  try {
    await processJobs(50);
  } catch (e) {
    console.error("[worker]", e);
  }
  await new Promise((r) => setTimeout(r, 5000));
}
