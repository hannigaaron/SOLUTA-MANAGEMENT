export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.WORKER_IN_PROCESS === "false") return;
  const { startWorkerLoop } = await import("./server/jobs");
  await import("./server/automations/engine"); // registriert Job-Handler
  startWorkerLoop();
}
