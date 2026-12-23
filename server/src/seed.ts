import "dotenv/config";
import bcrypt from "bcryptjs";
import { pool } from "./db";

async function seed() {
  const passwordHash = await bcrypt.hash("demo123", 10);

  await pool.query(
    `INSERT INTO users (name, email, password_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING`,
    ["Demo Agent", "your-new-agent@example.com", passwordHash]
  );

  const customers = [
    { name: "Shalini", email: "shalini@example.com" },
    { name: "Kishore", email: "kishore@example.com" },
    { name: "Sagarika", email: "sagarika@example.com" },
    { name: "Raghavi", email: "raghavi@example.com" },
  ];

  for (const c of customers) {
    await pool.query(
      `INSERT INTO customers (name, email)
       VALUES ($1, $2)
       ON CONFLICT (email) DO NOTHING`,
      [c.name, c.email]
    );
  }

  const custRes = await pool.query<{ id: number; email: string }>(
    `SELECT id, email FROM customers`
  );
  const idByEmail = new Map(custRes.rows.map((r) => [r.email, r.id]));

  const orders = [
    { email: "priya@example.com", num: "ORD-1001", status: "Delivered", total: 89.99 },
    { email: "arjun@example.com", num: "ORD-1002", status: "Shipped", total: 45.5 },
    { email: "meera@example.com", num: "ORD-1003", status: "Processing", total: 120.0 },
    { email: "rohan@example.com", num: "ORD-1004", status: "Refunded", total: 34.0 },
  ];

  for (const o of orders) {
    const customerId = idByEmail.get(o.email);
    if (!customerId) continue;
    await pool.query(
      `INSERT INTO orders (customer_id, order_number, status, total_amount)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (order_number) DO NOTHING`,
      [customerId, o.num, o.status, o.total]
    );
  }

  const countRes = await pool.query<{ total: string }>(
    `SELECT COUNT(*) AS total FROM tickets`
  );

  if (Number(countRes.rows[0].total) === 0) {
    const sampleTickets = [
      {
        email: "priya@example.com",
        subject: "Damaged ceramic mug received",
        status: "open",
        category: "Refund",
        sentiment: "angry",
        priority: "high",
        draft:
          "I'm very sorry your mug arrived damaged. Could you confirm order ORD-1001 so I can arrange a refund or replacement right away?",
        body: "My order ORD-1001 arrived completely shattered. This is terrible packaging—I want a refund immediately.",
      },
      {
        email: "arjun@example.com",
        subject: "Where is my package?",
        status: "open",
        category: "Shipping",
        sentiment: "neutral",
        priority: "medium",
        draft:
          "Thanks for reaching out about order ORD-1002. I'm checking the latest tracking update and will share an ETA shortly.",
        body: "Hi, my tracking for ORD-1002 hasn't moved in 3 days. When will it arrive?",
      },
      {
        email: "meera@example.com",
        subject: "Charged twice on my card",
        status: "pending",
        category: "Billing",
        sentiment: "angry",
        priority: "high",
        draft:
          "Thanks for flagging this. I'm checking the payment records for order ORD-1003 to confirm and reverse any duplicate charge.",
        body: "I see two charges of $120 for ORD-1003 on my statement. Please fix this asap.",
      },
      {
        email: "rohan@example.com",
        subject: "Thanks for the quick refund!",
        status: "resolved",
        category: "Refund",
        sentiment: "positive",
        priority: "low",
        draft:
          "Happy to help! Let us know if you need anything else in the future.",
        body: "Thank you so much for resolving ORD-1004 so quickly, appreciate the great service!",
      },
    ];

    for (const t of sampleTickets) {
      const customerId = idByEmail.get(t.email);
      if (!customerId) continue;

      const ticketRes = await pool.query<{ id: number }>(
        `INSERT INTO tickets (customer_id, subject, status, category, sentiment, priority, ai_draft)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [customerId, t.subject, t.status, t.category, t.sentiment, t.priority, t.draft]
      );

      await pool.query(
        `INSERT INTO messages (ticket_id, sender_type, body)
         VALUES ($1, 'customer', $2)`,
        [ticketRes.rows[0].id, t.body]
      );
    }
  }

  console.log("Seed complete! Demo agent: your-new-agent@example.com / demo123");
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });