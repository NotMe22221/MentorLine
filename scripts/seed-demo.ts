/**
 * Puts a few FICTIONAL tickets in the database so the mentor view has
 * something to show in a demo. They are stored with source = "simulated"
 * and appear with a SIMULATED badge. Usage: npm run seed:demo [-- ./data/mentorline.db]
 */
import { randomUUID } from "node:crypto";
import { TicketStore } from "../src/domain/store.js";

const path = process.argv[2] ?? process.env.DATABASE_PATH ?? "./data/mentorline.db";
const store = new TicketStore(path);
const demo = [
  { tableNo: 4, issue: "Webhook returns 403 after moving to a new tunnel URL", urgency: "high" as const },
  { tableNo: 17, issue: "Docker build fails on the M-series laptop", urgency: "medium" as const },
  { tableNo: 23, issue: "Wants a second opinion on the pitch deck flow", urgency: "low" as const },
];
for (const d of demo) {
  const { ticket } = store.createFromCall({ ...d, callKey: `seed-${randomUUID()}`, source: "simulated" });
  console.log(`SIMULATED ticket ${ticket.code}: table ${ticket.tableNo}, ${ticket.urgency}`);
}
store.close();
