import { EventEmitter } from "node:events";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { generateTicketCode } from "./ticketCode.js";
import { scrubIssue } from "./privacy.js";
import type { Clock, Ticket, TicketSource, TicketStatus, Urgency } from "./types.js";
import { systemClock } from "./types.js";

/**
 * SQLite persistence (Node's built-in node:sqlite, so there is no native
 * build step). What is stored, on purpose:
 *   tickets:    code, table number, short scrubbed issue, urgency, status, source,
 *               mentor display name, timestamps, and a keyed hash of the call id.
 *   call_ends:  hash of call id + session id, end status, duration, Twilio error code.
 * What is never stored: audio, caller phone numbers, raw transcripts, CallSid.
 */

interface TicketRow {
  id: number;
  code: string;
  table_no: number;
  issue: string;
  urgency: Urgency;
  status: TicketStatus;
  source: TicketSource;
  mentor: string | null;
  created_at: string;
  claimed_at: string | null;
  resolved_at: string | null;
  cancelled_at: string | null;
}

function toTicket(r: TicketRow): Ticket {
  return {
    id: r.id,
    code: r.code,
    tableNo: r.table_no,
    issue: r.issue,
    urgency: r.urgency,
    status: r.status,
    source: r.source,
    mentor: r.mentor,
    createdAt: r.created_at,
    claimedAt: r.claimed_at,
    resolvedAt: r.resolved_at,
    cancelledAt: r.cancelled_at,
  };
}

export type TransitionResult =
  | { ok: true; ticket: Ticket }
  | { ok: false; reason: "not_found" | "conflict"; ticket?: Ticket };

export interface CreateTicketInput {
  callKey: string;
  tableNo: number;
  issue: string;
  urgency: Urgency;
  source: TicketSource;
}

export class TicketStore extends EventEmitter {
  private readonly db: DatabaseSync;

  constructor(path: string, private readonly clock: Clock = systemClock, private readonly codeGen = generateTicketCode) {
    super();
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        table_no INTEGER NOT NULL,
        issue TEXT NOT NULL,
        urgency TEXT NOT NULL CHECK (urgency IN ('low','medium','high')),
        status TEXT NOT NULL CHECK (status IN ('open','claimed','resolved','cancelled')),
        source TEXT NOT NULL CHECK (source IN ('phone','simulated')),
        call_key TEXT UNIQUE,
        mentor TEXT,
        created_at TEXT NOT NULL,
        claimed_at TEXT,
        resolved_at TEXT,
        cancelled_at TEXT
      );
      CREATE INDEX IF NOT EXISTS tickets_status ON tickets(status);
      CREATE TABLE IF NOT EXISTS call_ends (
        call_key TEXT NOT NULL,
        session_key TEXT NOT NULL,
        status TEXT NOT NULL,
        duration_sec INTEGER,
        error_code TEXT,
        recorded_at TEXT NOT NULL,
        PRIMARY KEY (call_key, session_key)
      );
    `);
  }

  private now(): string {
    return this.clock().toISOString();
  }

  private byCode(code: string): Ticket | null {
    const row = this.db.prepare("SELECT * FROM tickets WHERE code = ?").get(code) as TicketRow | undefined;
    return row ? toTicket(row) : null;
  }

  get(code: string): Ticket | null {
    return this.byCode(code);
  }

  findByCallKey(callKey: string): Ticket | null {
    const row = this.db.prepare("SELECT * FROM tickets WHERE call_key = ?").get(callKey) as TicketRow | undefined;
    return row ? toTicket(row) : null;
  }

  /**
   * Creates the one ticket a call may produce. Idempotent per call: a second
   * confirmation, a reconnect or a duplicated message for the same call returns
   * the ticket that already exists instead of creating another one.
   */
  createFromCall(input: CreateTicketInput): { ticket: Ticket; created: boolean } {
    const existing = this.findByCallKey(input.callKey);
    if (existing) return { ticket: existing, created: false };
    const issue = scrubIssue(input.issue);
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = this.codeGen();
      try {
        this.db
          .prepare(
            `INSERT INTO tickets (code, table_no, issue, urgency, status, source, call_key, created_at)
             VALUES (?, ?, ?, ?, 'open', ?, ?, ?)`,
          )
          .run(code, input.tableNo, issue, input.urgency, input.source, input.callKey, this.now());
        const ticket = this.byCode(code);
        if (!ticket) throw new Error("ticket vanished after insert");
        this.emit("change", ticket);
        return { ticket, created: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/UNIQUE constraint failed: tickets\.call_key/.test(msg)) {
          const again = this.findByCallKey(input.callKey);
          if (again) return { ticket: again, created: false };
        }
        if (/UNIQUE constraint failed: tickets\.code/.test(msg)) continue;
        throw err;
      }
    }
    throw new Error("could not allocate a unique ticket code");
  }

  /** Open tickets for a table from the same source, so a simulated session never sees real tickets and vice versa. */
  openTicketsForTable(tableNo: number, source: TicketSource): Ticket[] {
    const rows = this.db
      .prepare("SELECT * FROM tickets WHERE table_no = ? AND source = ? AND status IN ('open','claimed') ORDER BY id")
      .all(tableNo, source) as unknown as TicketRow[];
    return rows.map(toTicket);
  }

  list(opts: { includeClosed?: boolean; limit?: number; source?: TicketSource } = {}): Ticket[] {
    const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
    const where: string[] = [];
    const args: Array<string | number> = [];
    if (!opts.includeClosed) where.push("status IN ('open','claimed')");
    if (opts.source) {
      where.push("source = ?");
      args.push(opts.source);
    }
    const sql = `SELECT * FROM tickets ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, limit) as unknown as TicketRow[]).map(toTicket);
  }

  claim(code: string, mentor: string): TransitionResult {
    const res = this.db
      .prepare("UPDATE tickets SET status = 'claimed', mentor = ?, claimed_at = ? WHERE code = ? AND status = 'open'")
      .run(mentor, this.now(), code);
    return this.afterTransition(code, Number(res.changes));
  }

  resolve(code: string, mentor: string): TransitionResult {
    const res = this.db
      .prepare(
        `UPDATE tickets SET status = 'resolved', resolved_at = ?, mentor = COALESCE(mentor, ?)
         WHERE code = ? AND status IN ('open','claimed')`,
      )
      .run(this.now(), mentor, code);
    return this.afterTransition(code, Number(res.changes));
  }

  /** Caller-initiated cancellation: only the call that created the ticket may cancel it. */
  cancelFromCall(code: string, callKey: string): TransitionResult {
    const res = this.db
      .prepare(
        "UPDATE tickets SET status = 'cancelled', cancelled_at = ? WHERE code = ? AND call_key = ? AND status IN ('open','claimed')",
      )
      .run(this.now(), code, callKey);
    return this.afterTransition(code, Number(res.changes));
  }

  private afterTransition(code: string, changes: number): TransitionResult {
    const ticket = this.byCode(code);
    if (!ticket) return { ok: false, reason: "not_found" };
    if (changes !== 1) return { ok: false, reason: "conflict", ticket };
    this.emit("change", ticket);
    return { ok: true, ticket };
  }

  /** Records a <Connect action> callback once; returns false for a duplicate delivery. */
  recordCallEnd(e: { callKey: string; sessionKey: string; status: string; durationSec: number | null; errorCode: string | null }): boolean {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO call_ends (call_key, session_key, status, duration_sec, error_code, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(e.callKey, e.sessionKey, e.status.slice(0, 20), e.durationSec, e.errorCode?.slice(0, 12) ?? null, this.now());
    return Number(res.changes) === 1;
  }

  countCallEnds(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM call_ends").get() as { n: number };
    return Number(row.n);
  }

  /** For tests and the privacy check: every column name in the database. */
  columnNames(): string[] {
    const cols: string[] = [];
    for (const table of ["tickets", "call_ends"]) {
      const rows = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      cols.push(...rows.map((r) => `${table}.${r.name}`));
    }
    return cols;
  }

  close(): void {
    this.db.close();
  }
}
