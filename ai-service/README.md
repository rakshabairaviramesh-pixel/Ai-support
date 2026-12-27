# AI Support Ticket Inbox

A full-stack, real-time e-commerce customer support helpdesk with decoupled AI triage, customer order context, and live agent-customer messaging. Built with **React + Tailwind**, **Node.js / Express / Socket.io**, and **Python FastAPI**, backed by **Neon PostgreSQL**.

- **Live Demo:** `[add deployed URL once live, or remove this line]`
- **Demo Video (45s):** `[add Loom / YouTube link]`
- **Demo Agent Login:** `agent@demo.com` / `demo123` *(update if you hashed a different password)*

## Features

- **Customer Portal:** Submit support tickets and exchange messages in real time.
- **Agent Workspace:** JWT-protected inbox with search, status filters, pagination, customer order history beside the conversation, and editable AI reply drafts.
- **AI Triage Microservice (FastAPI):** Classifies incoming tickets with `category`, `sentiment`, `priority`, and a `suggested_reply`.
- **Real-Time Messaging (Socket.io):** Room-based WebSocket broadcasts (`agents` and `ticket_<id>`) keep both portals synced without page reloads.
- **Graceful Degradation:** The AI `/analyze` call runs **outside** the PostgreSQL transaction with a 3-second timeout and fallback tags so tickets still save if the AI service is slow or down.

## Architecture

```text
React Frontend (5173)  ──REST + Socket.io──►  Node.js / Express API (4000)  ──►  Neon PostgreSQL
                                                       │
                                                 HTTP /analyze
                                                 (3s timeout)
                                                       ▼
                                              Python FastAPI (8000)
```

## Key Engineering Decisions

- **Decoupled AI triage outside SQL transactions:** Calling FastAPI outside the database transaction avoids holding DB connections open during external HTTP I/O and guarantees ticket creation succeeds with fallback tags on timeouts or outages.
- **Isolated WebSocket rooms:** Separate `agents` and `ticket_<id>` rooms ensure customers only receive updates for their own conversation while agents see live queue activity.
- **Auth & validation:** Agent routes use `bcrypt`-hashed passwords and JWT auth; incoming payloads are validated with Zod.

## Local Setup

### 1. Database (Neon PostgreSQL)
Run your `schema.sql` in the Neon SQL Editor (or any PostgreSQL instance) to create `users`, `customers`, `orders`, `tickets`, and `messages`.

### 2. AI Service (`ai-service/`)
```bash
cd ai-service
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
*(Replace `main` if your FastAPI entrypoint filename differs.)*

### 3. Backend API (`server/`)
```bash
cd server
cp .env.example .env   # Fill in DATABASE_URL and JWT_SECRET
npm install
npx tsx src/seed.ts    # Seeds demo agent, customers, orders, and tickets
npm run dev
```

### 4. Frontend (`client/`)
```bash
cd client
cp .env.example .env   # Confirm VITE_API_URL=http://localhost:4000
npm install
npm run dev
```

Open `http://localhost:5173` and sign in with the demo credentials above.

## Planned Improvements

- Order- and policy-aware AI drafts with human-in-the-loop refund/replacement actions
- Two-way Gmail threading and webhook idempotency
- Automated API integration tests and Docker Compose setup