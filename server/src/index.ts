import "dotenv/config";
import http from "http";
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { z } from "zod";
import { pool } from "./db";

const PORT = Number(process.env.PORT) || 4000;
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";
const JWT_SECRET = process.env.JWT_SECRET || "dev_fallback_secret_change_me";

interface AuthPayload {
  userId: number;
  email: string;
  name: string;
}

interface AIResult {
  category: string;
  sentiment: string;
  priority: string;
  suggested_reply: string;
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CLIENT_URL, methods: ["GET", "POST", "PATCH"] },
});

app.use(cors({ origin: CLIENT_URL }));
app.use(express.json());

// --- Validation Schemas ---
const emailSchema = z
  .string()
  .trim()
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please enter a valid email");

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

const createTicketSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  subject: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(4000),
});

const createMessageSchema = z.object({
  sender_type: z.enum(["customer", "agent"]),
  body: z.string().trim().min(1).max(4000),
});

const patchTicketSchema = z.object({
  status: z.enum(["open", "pending", "resolved"]).optional(),
  assigned_agent_id: z.number().int().positive().nullable().optional(),
});

// --- Auth Helpers ---
function readToken(authHeader?: string): AuthPayload | null {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7);
  try {
    return jwt.verify(token, JWT_SECRET) as AuthPayload;
  } catch {
    return null;
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const payload = readToken(req.headers.authorization);
  if (!payload) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.locals.user = payload;
  next();
}

function parseTicketId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// --- Socket.io Rooms ---
io.on("connection", (socket) => {
  socket.on("agents:join", (token: unknown) => {
    if (typeof token !== "string") return;
    try {
      jwt.verify(token, JWT_SECRET);
      socket.join("agents");
    } catch {
      socket.emit("auth:error", "Invalid agent token");
    }
  });

  socket.on("ticket:join", (ticketId: unknown) => {
    const id = Number(ticketId);
    if (Number.isInteger(id) && id > 0) {
      socket.join(`ticket_${id}`);
    }
  });
});

// --- Routes ---
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "server" });
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
      return;
    }

    const { email, password } = parsed.data;
    const result = await pool.query(
      `SELECT id, name, email, password_hash FROM users WHERE email = $1`,
      [email.toLowerCase()]
    );

    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, name: user.name },
      JWT_SECRET,
      { expiresIn: "24h" }
    );

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email },
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/tickets", requireAuth, async (req, res, next) => {
  try {
    const rawStatus = typeof req.query.status === "string" ? req.query.status : "all";
    const allowedStatuses = ["open", "pending", "resolved"];
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (allowedStatuses.includes(rawStatus)) {
      params.push(rawStatus);
      conditions.push(`t.status = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      conditions.push(
        `(t.subject ILIKE $${idx} OR c.name ILIKE $${idx} OR c.email ILIKE $${idx})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*) AS total
       FROM tickets t
       JOIN customers c ON c.id = t.customer_id
       ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0].total);

    const listRes = await pool.query(
      `SELECT t.*, c.name AS customer_name, c.email AS customer_email
       FROM tickets t
       JOIN customers c ON c.id = t.customer_id
       ${whereClause}
       ORDER BY t.updated_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    res.json({
      tickets: listRes.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get("/api/tickets/:id", requireAuth, async (req, res, next) => {
  try {
    const ticketId = parseTicketId(String(req.params.id));
    if (!ticketId) {
      res.status(400).json({ error: "Invalid ticket id" });
      return;
    }

    const ticketRes = await pool.query(
      `SELECT t.*, c.name AS customer_name, c.email AS customer_email
       FROM tickets t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.id = $1`,
      [ticketId]
    );

    const ticket = ticketRes.rows[0];
    if (!ticket) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }

    const [messagesRes, ordersRes] = await Promise.all([
      pool.query(
        `SELECT * FROM messages WHERE ticket_id = $1 ORDER BY created_at ASC`,
        [ticketId]
      ),
      pool.query(
        `SELECT * FROM orders WHERE customer_id = $1 ORDER BY ordered_at DESC LIMIT 5`,
        [ticket.customer_id]
      ),
    ]);

    res.json({
      ticket,
      messages: messagesRes.rows,
      orders: ordersRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/tickets", async (req, res, next) => {
  try {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
      return;
    }

    const { name, email, subject, message } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    // 1. Save customer + ticket + first message atomically first
    const client = await pool.connect();
    let createdTicket: { id: number; customer_id: number };
    let firstMessage: Record<string, unknown>;

    try {
      await client.query("BEGIN");

      const customerRes = await client.query<{ id: number }>(
        `INSERT INTO customers (name, email)
         VALUES ($1, $2)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [name, normalizedEmail]
      );
      const customerId = customerRes.rows[0].id;

      const ticketRes = await client.query<{ id: number; customer_id: number }>(
        `INSERT INTO tickets (customer_id, subject)
         VALUES ($1, $2)
         RETURNING *`,
        [customerId, subject]
      );
      createdTicket = ticketRes.rows[0];

      const msgRes = await client.query(
        `INSERT INTO messages (ticket_id, sender_type, body)
         VALUES ($1, 'customer', $2)
         RETURNING *`,
        [createdTicket.id, message]
      );
      firstMessage = msgRes.rows[0];

      await client.query("COMMIT");
    } catch (dbErr) {
      await client.query("ROLLBACK");
      throw dbErr;
    } finally {
      client.release();
    }

    // 2. Call Python FastAPI OUTSIDE the SQL transaction with a 3s timeout
    let aiResult: AIResult = {
      category: "General",
      sentiment: "neutral",
      priority: "medium",
      suggested_reply: "",
    };

    try {
      const aiRes = await fetch(`${AI_SERVICE_URL}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message }),
        signal: AbortSignal.timeout(3000),
      });
      if (aiRes.ok) {
        aiResult = (await aiRes.json()) as AIResult;
      }
    } catch (aiErr) {
      console.error("AI service unavailable, saving fallback tags:", aiErr);
    }

    // 3. Save AI enrichment and broadcast live to agents
    const updatedRes = await pool.query(
      `UPDATE tickets
       SET category = $1, sentiment = $2, priority = $3, ai_draft = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [
        aiResult.category,
        aiResult.sentiment,
        aiResult.priority,
        aiResult.suggested_reply,
        createdTicket.id,
      ]
    );

    const enrichedTicket = {
      ...updatedRes.rows[0],
      customer_name: name,
      customer_email: normalizedEmail,
    };

    io.to("agents").emit("ticket:created", enrichedTicket);

    res.status(201).json({
      ticket: enrichedTicket,
      messages: [firstMessage],
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/tickets/:id/messages", async (req, res, next) => {
  try {
    const ticketId = parseTicketId(String(req.params.id));
    if (!ticketId) {
      res.status(400).json({ error: "Invalid ticket id" });
      return;
    }

    const parsed = createMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
      return;
    }

    // Require JWT when sending as an agent
    if (parsed.data.sender_type === "agent" && !readToken(req.headers.authorization)) {
      res.status(401).json({ error: "Agent authentication required" });
      return;
    }

    const ticketCheck = await pool.query(`SELECT id FROM tickets WHERE id = $1`, [ticketId]);
    if (ticketCheck.rows.length === 0) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }

    const msgRes = await pool.query(
      `INSERT INTO messages (ticket_id, sender_type, body)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [ticketId, parsed.data.sender_type, parsed.data.body]
    );
    const message = msgRes.rows[0];

    const ticketUpdate = await pool.query(
      `UPDATE tickets SET updated_at = NOW() WHERE id = $1 RETURNING updated_at`,
      [ticketId]
    );

    io.to(`ticket_${ticketId}`).emit("message:new", message);
    io.to("agents").emit("ticket:updated", {
      id: ticketId,
      updated_at: ticketUpdate.rows[0].updated_at,
    });

    res.status(201).json(message);
  } catch (err) {
    next(err);
  }
});

app.patch("/api/tickets/:id", requireAuth, async (req, res, next) => {
  try {
    const ticketId = parseTicketId(String(req.params.id));
    if (!ticketId) {
      res.status(400).json({ error: "Invalid ticket id" });
      return;
    }

    const parsed = patchTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
      return;
    }

    const updates: string[] = [];
    const values: unknown[] = [];

    if (parsed.data.status !== undefined) {
      values.push(parsed.data.status);
      updates.push(`status = $${values.length}`);
    }
    if (parsed.data.assigned_agent_id !== undefined) {
      values.push(parsed.data.assigned_agent_id);
      updates.push(`assigned_agent_id = $${values.length}`);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: "No valid fields to update" });
      return;
    }

    values.push(ticketId);
    const result = await pool.query(
      `UPDATE tickets
       SET ${updates.join(", ")}, updated_at = NOW()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }

    io.to("agents").emit("ticket:updated", result.rows[0]);
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});