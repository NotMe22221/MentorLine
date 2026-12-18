export type Urgency = "low" | "medium" | "high";
export type TicketStatus = "open" | "claimed" | "resolved" | "cancelled";
/** "phone" = a real Twilio call; "simulated" = the local transcript simulator (a developer/test tool). Never mixed. */
export type TicketSource = "phone" | "simulated";

export interface Ticket {
  id: number;
  code: string;
  tableNo: number;
  issue: string;
  urgency: Urgency;
  status: TicketStatus;
  source: TicketSource;
  mentor: string | null;
  createdAt: string;
  claimedAt: string | null;
  resolvedAt: string | null;
  cancelledAt: string | null;
}

export interface RequestSlots {
  tableNo: number | null;
  issue: string | null;
  urgency: Urgency | null;
}

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();
