import { describe, expect, it } from "vitest";
import { TicketStore } from "../src/domain/store.js";

const input = { callKey: "k1", tableNo: 4, issue: "Webhook 403", urgency: "high" as const, source: "phone" as const };

describe("ticket store", () => {
  it("is idempotent per call key", () => {
    const s = new TicketStore(":memory:");
    const a = s.createFromCall(input);
    const b = s.createFromCall({ ...input, issue: "different" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.ticket.code).toBe(a.ticket.code);
    expect(s.list()).toHaveLength(1);
  });

  it("retries when a generated code collides", () => {
    const codes = ["A100", "A100", "B200"];
    const s = new TicketStore(":memory:", undefined, () => codes.shift()!);
    expect(s.createFromCall(input).ticket.code).toBe("A100");
    expect(s.createFromCall({ ...input, callKey: "k2" }).ticket.code).toBe("B200");
  });

  it("claims once, then resolves; conflicting claims are refused", () => {
    const s = new TicketStore(":memory:");
    const { ticket } = s.createFromCall(input);
    const changes: string[] = [];
    s.on("change", (t) => changes.push(t.status));
    expect(s.claim(ticket.code, "Ada").ok).toBe(true);
    const second = s.claim(ticket.code, "Grace");
    expect(second).toMatchObject({ ok: false, reason: "conflict" });
    expect(s.resolve(ticket.code, "Ada")).toMatchObject({ ok: true, ticket: { status: "resolved", mentor: "Ada" } });
    expect(s.resolve(ticket.code, "Ada")).toMatchObject({ ok: false, reason: "conflict" });
    expect(s.claim("Z999", "Ada")).toMatchObject({ ok: false, reason: "not_found" });
    expect(changes).toEqual(["claimed", "resolved"]);
    expect(s.list()).toHaveLength(0);
    expect(s.list({ includeClosed: true })).toHaveLength(1);
  });

  it("lets only the creating call cancel a ticket", () => {
    const s = new TicketStore(":memory:");
    const { ticket } = s.createFromCall(input);
    expect(s.cancelFromCall(ticket.code, "someone-else").ok).toBe(false);
    expect(s.cancelFromCall(ticket.code, "k1")).toMatchObject({ ok: true, ticket: { status: "cancelled" } });
  });

  it("records <Connect action> callbacks once", () => {
    const s = new TicketStore(":memory:");
    const e = { callKey: "c", sessionKey: "s", status: "ended", durationSec: 25, errorCode: null };
    expect(s.recordCallEnd(e)).toBe(true);
    expect(s.recordCallEnd(e)).toBe(false);
    expect(s.countCallEnds()).toBe(1);
  });
});

describe("source separation", () => {
  it("never mixes simulated and real tickets in lists or duplicate checks", () => {
    const store = new TicketStore(":memory:");
    store.createFromCall({ callKey: "p", tableNo: 9, issue: "Real", urgency: "high", source: "phone" });
    store.createFromCall({ callKey: "s", tableNo: 9, issue: "Sim", urgency: "low", source: "simulated" });
    expect(store.list({ source: "phone" }).map((t) => t.issue)).toEqual(["Real"]);
    expect(store.openTicketsForTable(9, "phone").map((t) => t.issue)).toEqual(["Real"]);
    expect(store.openTicketsForTable(9, "simulated").map((t) => t.issue)).toEqual(["Sim"]);
    store.close();
  });
});
