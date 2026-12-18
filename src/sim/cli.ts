import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { TicketStore } from "../domain/store.js";
import { spokenTicketCode } from "../domain/ticketCode.js";
import { SIMULATED_BANNER } from "../call/speech.js";
import { ScriptError, SimulatedCall, runScript } from "./harness.js";

/**
 * Usage:
 *   npm run sim                              run every script in sim/transcripts
 *   npm run sim -- sim/transcripts/01-live-correction.txt
 *   npm run sim -- --interactive             type caller lines yourself
 *   add --db ./data/dev.db                   development only: write SIMULATED tickets to a database. A local
 *                                            server shows them only with SHOW_SIMULATED_TICKETS=true and NODE_ENV
 *                                            not "production"; refused outright when NODE_ENV=production.
 *
 * Always uses the local parser (no network). Tickets are stored with source = "simulated".
 */

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dbIdx = args.indexOf("--db");
  const dbPath = dbIdx >= 0 ? (args[dbIdx + 1] ?? ":memory:") : ":memory:";
  const rest = dbIdx >= 0 ? args.filter((_, i) => i !== dbIdx && i !== dbIdx + 1) : args;
  if (dbPath !== ":memory:" && (process.env.NODE_ENV ?? "").toLowerCase() === "production") {
    console.error("Refusing --db with NODE_ENV=production: the simulator is a development and test tool only.");
    process.exitCode = 1;
    return;
  }
  const store = new TicketStore(dbPath);
  console.log(SIMULATED_BANNER);
  console.log(`Ticket store: ${dbPath === ":memory:" ? "in-memory (discarded at exit)" : dbPath}\n`);

  if (rest.includes("--interactive")) {
    await interactive(store);
    store.close();
    return;
  }

  const files = rest.length > 0 ? rest : readdirSync("sim/transcripts").filter((f) => f.endsWith(".txt")).sort().map((f) => join("sim/transcripts", f));
  let failed = 0;
  for (const file of files) {
    console.log(`=== ${basename(file)} ===`);
    try {
      const call = await runScript(readFileSync(file, "utf8"), { store });
      console.log(call.format());
      const t = store.findByCallKey(call.session.callKey);
      console.log(t ? `   -> ticket ${t.code} (${spokenTicketCode(t.code)}), status ${t.status}, source ${t.source}\n` : "   -> no ticket\n");
    } catch (err) {
      failed++;
      console.log(`   FAILED: ${err instanceof ScriptError ? err.message : String(err)}\n`);
    }
  }
  store.close();
  if (failed > 0) {
    console.log(`${failed} script(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log(`All ${files.length} simulated call script(s) passed.`);
  }
}

async function interactive(store: TicketStore): Promise<void> {
  const rl = createInterface({ input: stdin, output: stdout });
  const call = new SimulatedCall({ store });
  console.log(`MentorLine (sim): ${call.session.greeting()}`);
  console.log("(type what the caller says; !interrupt, !dtmf 21#, !drop, !timeout also work; Ctrl+C to quit)\n");
  while (!call.ended && !call.dropped) {
    const line = (await rl.question("Caller    (sim): ")).trim();
    if (line === "!drop") call.drop();
    else if (line === "!timeout") console.log(`MentorLine (sim): ${call.timeout().say}`);
    else if (line.startsWith("!interrupt")) call.interrupt();
    else if (line.startsWith("!dtmf")) {
      const r = await call.dtmf(line.replace(/^!dtmf\s*/, "").replace(/\s+/g, "").split(""));
      if (r) console.log(`MentorLine (sim): ${r.say}`);
    } else console.log(`MentorLine (sim): ${(await call.caller(line)).say}`);
  }
  const t = store.findByCallKey(call.session.callKey);
  console.log(t ? `\n-> SIMULATED ticket ${t.code}, table ${t.tableNo}, ${t.urgency}` : "\n-> no ticket created");
  rl.close();
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
