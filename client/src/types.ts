export type TicketStatus = "open" | "pending" | "resolved";

export interface AgentUser {
  id: number;
  name: string;
  email: string;
}

export interface Ticket {
  id: number;
  customer_id: number;
  assigned_agent_id: number | null;
  subject: string;
  status: TicketStatus;
  category: string;
  sentiment: string;
  priority: string;
  ai_draft: string;
  created_at: string;
  updated_at: string;
  customer_name: string;
  customer_email: string;
}

export interface Message {
  id: number;
  ticket_id: number;
  sender_type: "customer" | "agent";
  body: string;
  created_at: string;
}

export interface Order {
  id: number;
  customer_id: number;
  order_number: string;
  status: string;
  total_amount: string | number;
  ordered_at: string;
}