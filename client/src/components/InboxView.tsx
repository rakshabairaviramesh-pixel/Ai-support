import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import axios from "axios";
import { io, type Socket } from "socket.io-client";
import {
  Headphones,
  LogOut,
  MessageSquare,
  Package,
  Search,
  Send,
  Sparkles,
  Tag,
  User,
} from "lucide-react";
import { api, API_URL } from "../api";
import type { AgentUser, Message, Order, Ticket, TicketStatus } from "../types";

interface InboxViewProps {
  token: string;
  user: AgentUser;
  onLogout: () => void;
  onOpenPortal: () => void;
}

const STATUS_TABS: Array<"all" | TicketStatus> = ["all", "open", "pending", "resolved"];

function sentimentBadge(sentiment: string) {
  if (sentiment === "angry") return "bg-red-100 text-red-700 border-red-200";
  if (sentiment === "positive") return "bg-emerald-100 text-emerald-700 border-emerald-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function priorityBadge(priority: string) {
  if (priority === "high") return "bg-orange-100 text-orange-700 border-orange-200";
  if (priority === "low") return "bg-sky-100 text-sky-700 border-sky-200";
  return "bg-amber-100 text-amber-700 border-amber-200";
}

function sortByUpdatedDesc(list: Ticket[]) {
  return [...list].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export function InboxView({ token, user, onLogout, onOpenPortal }: InboxViewProps) {
  const [statusFilter, setStatusFilter] = useState<"all" | TicketStatus>("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);

  const [replyText, setReplyText] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [sending, setSending] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const selectedIdRef = useRef<number | null>(null);
  const statusFilterRef = useRef<"all" | TicketStatus>("all");

  selectedIdRef.current = selectedId;
  statusFilterRef.current = statusFilter;

  const handleAuthError = useCallback(
    (err: unknown) => {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        onLogout();
      }
    },
    [onLogout]
  );

  // Debounce search typing
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch ticket list whenever filter or search changes
  const fetchTickets = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.get<{ tickets: Ticket[] }>("/api/tickets", {
        params: { status: statusFilter, search: searchQuery || undefined },
      });
      setTickets(res.data.tickets);
      setSelectedId((prev) => {
        if (prev && res.data.tickets.some((t) => t.id === prev)) return prev;
        return res.data.tickets[0]?.id ?? null;
      });
    } catch (err) {
      handleAuthError(err);
    } finally {
      setLoadingList(false);
    }
  }, [statusFilter, searchQuery, handleAuthError]);

  useEffect(() => {
    void fetchTickets();
  }, [fetchTickets]);

  // Fetch active ticket detail + messages + orders
  useEffect(() => {
    if (!selectedId) {
      setSelectedTicket(null);
      setMessages([]);
      setOrders([]);
      return;
    }

    socketRef.current?.emit("ticket:join", selectedId);

    let cancelled = false;
    api
      .get<{ ticket: Ticket; messages: Message[]; orders: Order[] }>(
        `/api/tickets/${selectedId}`
      )
      .then((res) => {
        if (cancelled) return;
        setSelectedTicket(res.data.ticket);
        setMessages(res.data.messages);
        setOrders(res.data.orders);
      })
      .catch(handleAuthError);

    return () => {
      cancelled = true;
    };
  }, [selectedId, handleAuthError]);

  // Single live Socket.io connection for the inbox
  useEffect(() => {
    const socket = io(API_URL);
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("agents:join", token);
      if (selectedIdRef.current) {
        socket.emit("ticket:join", selectedIdRef.current);
      }
    });

    socket.on("ticket:created", (incoming: Ticket) => {
      const filter = statusFilterRef.current;
      if (filter !== "all" && incoming.status !== filter) return;
      setTickets((prev) => {
        if (prev.some((t) => t.id === incoming.id)) return prev;
        return sortByUpdatedDesc([incoming, ...prev]);
      });
    });

    socket.on("ticket:updated", (patch: Partial<Ticket> & { id: number }) => {
      setTickets((prev) => {
        const exists = prev.some((t) => t.id === patch.id);
        if (!exists) return prev;
        const filter = statusFilterRef.current;
        const updated = prev
          .map((t) => (t.id === patch.id ? { ...t, ...patch } : t))
          .filter((t) => filter === "all" || t.status === filter);
        return sortByUpdatedDesc(updated);
      });

      if (selectedIdRef.current === patch.id) {
        setSelectedTicket((prev) => (prev ? { ...prev, ...patch } : prev));
      }
    });

    socket.on("message:new", (msg: Message) => {
      if (msg.ticket_id !== selectedIdRef.current) return;
      setMessages((prev) =>
        prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
      );
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token]);

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setSending(true);
    try {
      const res = await api.post<Message>(
        `/api/tickets/${selectedId}/messages`,
        { sender_type: "agent", body: replyText.trim() }
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.data.id) ? prev : [...prev, res.data]
      );
      setReplyText("");
    } catch (err) {
      handleAuthError(err);
    } finally {
      setSending(false);
    }
  }

  async function handleStatusChange(nextStatus: TicketStatus) {
    if (!selectedId) return;
    try {
      const res = await api.patch<Ticket>(`/api/tickets/${selectedId}`, {
        status: nextStatus,
      });
      setSelectedTicket((prev) => (prev ? { ...prev, ...res.data } : prev));
      setTickets((prev) =>
        prev
          .map((t) => (t.id === selectedId ? { ...t, ...res.data } : t))
          .filter((t) => statusFilter === "all" || t.status === statusFilter)
      );
    } catch (err) {
      handleAuthError(err);
    }
  }

  async function handleToggleAssign() {
    if (!selectedTicket) return;
    const nextAgentId =
      selectedTicket.assigned_agent_id === user.id ? null : user.id;
    try {
      const res = await api.patch<Ticket>(`/api/tickets/${selectedTicket.id}`, {
        assigned_agent_id: nextAgentId,
      });
      setSelectedTicket((prev) => (prev ? { ...prev, ...res.data } : prev));
    } catch (err) {
      handleAuthError(err);
    }
  }

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
            <Headphones className="w-4 h-4" />
          </div>
          <span className="font-bold text-slate-900">AI Support Inbox</span>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onOpenPortal}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-700 border border-indigo-200 bg-indigo-50 px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Open Customer Portal
          </button>
          <span className="text-xs text-slate-600 hidden sm:inline">
            Signed in as <strong>{user.name}</strong>
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </header>

      {/* 3-Column Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Left Column: Ticket Queue */}
        <aside className="w-80 shrink-0 bg-white border-r border-slate-200 flex flex-col">
          <div className="p-3 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search tickets or customers..."
                className="w-full pl-8 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex gap-1 bg-slate-100 p-1 rounded-lg">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`flex-1 text-xs font-medium py-1 rounded-md capitalize transition cursor-pointer ${
                    statusFilter === tab
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loadingList ? (
              <p className="p-4 text-sm text-slate-500">Loading tickets...</p>
            ) : tickets.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No tickets match this view.</p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-3.5 transition cursor-pointer ${
                    selectedId === t.id
                      ? "bg-indigo-50 border-l-4 border-indigo-600"
                      : "hover:bg-slate-50 border-l-4 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {t.customer_name}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      #{t.id}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 truncate mt-0.5">
                    {t.subject}
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium">
                      {t.category}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border font-medium capitalize ${sentimentBadge(
                        t.sentiment
                      )}`}
                    >
                      {t.sentiment}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border font-medium capitalize ${priorityBadge(
                        t.priority
                      )}`}
                    >
                      {t.priority}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Center Column: Conversation Thread */}
        <section className="flex-1 flex flex-col min-w-0 bg-slate-50">
          {!selectedTicket ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400">
              <MessageSquare className="w-10 h-10 mb-2" />
              <p className="text-sm">Select a ticket to view the conversation</p>
            </div>
          ) : (
            <>
              <div className="bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 truncate">
                    {selectedTicket.subject}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {selectedTicket.customer_name} • {selectedTicket.customer_email}
                  </p>
                </div>

                <select
                  value={selectedTicket.status}
                  onChange={(e) => void handleStatusChange(e.target.value as TicketStatus)}
                  className="text-xs font-medium border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 capitalize"
                >
                  <option value="open">Open</option>
                  <option value="pending">Pending</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${
                      msg.sender_type === "agent" ? "justify-end" : "justify-start"
                    }`}
                  >
                    <div
                      className={`max-w-[72%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                        msg.sender_type === "agent"
                          ? "bg-indigo-600 text-white"
                          : "bg-white border border-slate-200 text-slate-800"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.body}</p>
                      <p
                        className={`text-[10px] mt-1 ${
                          msg.sender_type === "agent" ? "text-indigo-200" : "text-slate-400"
                        }`}
                      >
                        {msg.sender_type === "agent" ? "Agent" : selectedTicket.customer_name} •{" "}
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* AI Draft Banner + Reply Composer */}
              <div className="bg-white border-t border-slate-200 p-4 space-y-3">
                {selectedTicket.ai_draft && (
                  <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex items-start justify-between gap-3">
                    <div className="text-xs text-indigo-950">
                      <div className="flex items-center gap-1.5 font-semibold text-indigo-700 mb-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        AI Suggested Reply
                      </div>
                      <p>{selectedTicket.ai_draft}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyText(selectedTicket.ai_draft)}
                      className="shrink-0 text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      Use Draft
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendReply} className="flex gap-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Type your reply to the customer..."
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    Send
                  </button>
                </form>
              </div>
            </>
          )}
        </section>

        {/* Right Column: Customer Context */}
        <aside className="w-72 shrink-0 bg-white border-l border-slate-200 p-4 overflow-y-auto hidden lg:block">
          {!selectedTicket ? (
            <p className="text-xs text-slate-400">Customer details appear here.</p>
          ) : (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                  <User className="w-3.5 h-3.5" />
                  Customer
                </h3>
                <p className="text-sm font-bold text-slate-900">
                  {selectedTicket.customer_name}
                </p>
                <p className="text-xs text-slate-500">{selectedTicket.customer_email}</p>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-2.5">
                  <Tag className="w-3.5 h-3.5" />
                  AI Triage
                </h3>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Category</dt>
                    <dd className="font-medium text-slate-900">{selectedTicket.category}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Sentiment</dt>
                    <dd className="font-medium text-slate-900 capitalize">
                      {selectedTicket.sentiment}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Priority</dt>
                    <dd className="font-medium text-slate-900 capitalize">
                      {selectedTicket.priority}
                    </dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={() => void handleToggleAssign()}
                  className="mt-3 w-full py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-700 cursor-pointer"
                >
                  {selectedTicket.assigned_agent_id === user.id
                    ? "Assigned to you (Unassign)"
                    : "Assign to me"}
                </button>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-2.5">
                  <Package className="w-3.5 h-3.5" />
                  Recent Orders
                </h3>
                {orders.length === 0 ? (
                  <p className="text-xs text-slate-400">No orders found for this customer.</p>
                ) : (
                  <div className="space-y-2">
                    {orders.map((order) => (
                      <div
                        key={order.id}
                        className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                      >
                        <div className="flex justify-between font-semibold text-slate-800">
                          <span>{order.order_number}</span>
                          <span>${Number(order.total_amount).toFixed(2)}</span>
                        </div>
                        <p className="text-slate-500 mt-0.5">{order.status}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}