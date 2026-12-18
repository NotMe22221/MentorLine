import { buildApp } from "./app.js";
import { configWarnings, loadConfig } from "./config.js";
import { TicketStore } from "./domain/store.js";
import { systemClock } from "./domain/types.js";
import { createNlu } from "./nlu/index.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new TicketStore(config.databasePath, systemClock);
  let app: Awaited<ReturnType<typeof buildApp>>["app"] | null = null;
  const nlu = createNlu(config, (reason) => app?.log.warn({ event: "nlu_fallback", reason }, "nlu_fallback"));
  ({ app } = await buildApp({ config, store, nlu, clock: systemClock }));

  for (const w of configWarnings(config)) app.log.warn(w);
  app.log.info(
    {
      nlu: config.nluMode === "local" || (config.nluMode === "auto" && !config.anthropicKeyPresent) ? "local" : `claude:${config.claudeModel}`,
      callMaxSeconds: config.callMaxSeconds,
    },
    "MentorLine starting",
  );

  const shutdown = async (signal: string) => {
    app?.log.info(`${signal} received, shutting down`);
    await app?.close();
    store.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
