import { useEffect, useState, type FormEvent } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import { Send, PlusCircle, Headphones, CheckCircle2 } from "lucide-react";
import { api, API_URL } from "../api";
import type { Message, Ticket } from "../types";

interface CustomerPortalProps {
  onOpenInbox: () => void;
}

export function CustomerPortal({ onOpenInbox }: CustomerPortalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");

  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [followUp, setFollowUp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!activeTicket) return;

    const socket = io(API_URL);
    socket.emit("ticket:join", activeTicket.id);

    socket.on("message:new", (incoming: Message) => {
      if (incoming.ticket_id !== activeTicket.id) return;
      setMessages((prev) =>
        prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
      );
    });

    return () => {
      socket.disconnect();
    };
  }, [activeTicket]);

  async function handleCreateTicket(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await api.post<{ ticket: Ticket; messages: Message[] }>(
        "/api/tickets",
        { name, email, subject, message }
      );
      setActiveTicket(res.data.ticket);
      setMessages(res.data.messages);
    } catch (err) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.error || "Could not submit ticket.");
      } else {
        setError("Could not submit ticket.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendFollowUp(e: FormEvent) {
    e.preventDefault();
    if (!activeTicket || !followUp.trim()) return;
    setSending(true);
    try {
      const res = await api.post<Message>(
        `/api/tickets/${activeTicket.id}/messages`,
        { sender_type: "customer", body: followUp.trim() }
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.data.id) ? prev : [...prev, res.data]
      );
      setFollowUp("");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
            <Headphones className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900">Customer Support Portal</h1>
            <p className="text-xs text-slate-500">Demo storefront helpdesk</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenInbox}
          className="text-sm font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
        >
          Agent Inbox
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        {!activeTicket ? (
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
            <h2 className="text-lg font-bold text-slate-900">Submit a support request</h2>
            <p className="text-sm text-slate-500 mt-1 mb-5">
              Our AI triage service will classify your request and connect you with an agent live.
            </p>

            <form onSubmit={handleCreateTicket} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Your name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ananya Rao"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ananya@example.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Subject
                </label>
                <input
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="My package arrived damaged"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Message
                </label>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us what happened with your order..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {error && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition cursor-pointer"
              >
                {submitting ? "Submitting & running AI triage..." : "Submit Ticket"}
              </button>
            </form>
          </div>
        ) : (
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-sm flex flex-col h-[75vh]">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  Ticket #{activeTicket.id} created
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-0.5">
                  {activeTicket.subject}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTicket(null);
                  setMessages([]);
                  setSubject("");
                  setMessage("");
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg px-2.5 py-1.5 cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                New ticket
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${
                    msg.sender_type === "customer" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                      msg.sender_type === "customer"
                        ? "bg-emerald-600 text-white"
                        : "bg-white border border-slate-200 text-slate-800"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.body}</p>
                    <p
                      className={`text-[10px] mt-1 ${
                        msg.sender_type === "customer" ? "text-emerald-100" : "text-slate-400"
                      }`}
                    >
                      {msg.sender_type === "customer" ? "You" : "Support Agent"} •{" "}
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleSendFollowUp}
              className="p-3 border-t border-slate-200 flex items-center gap-2 bg-white rounded-b-2xl"
            >
              <input
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                placeholder="Write a follow-up message..."
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={sending || !followUp.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}