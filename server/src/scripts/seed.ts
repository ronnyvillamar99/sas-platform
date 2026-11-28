/**
 * Seed script.
 *   npm run seed          → admin user + default settings
 *   npm run seed:demo     → also demo applications, plans, clients, subscriptions
 *                           and a few months of paid invoices (for the dashboard)
 */
import bcrypt from "bcryptjs";
import { connectDb, disconnectDb } from "../db/connection";
import { env } from "../config/env";
import { User } from "../models/User";
import { Settings, getSettings, nextSequence } from "../models/Setting";
import { Client } from "../models/Client";
import { Application } from "../models/Application";
import { Plan } from "../models/Plan";
import { Subscription, clampBillingDay, addMonthsClamped } from "../models/Subscription";
import { Invoice, formatInvoiceNumber, type InvoiceItem } from "../models/Invoice";
import { generateApiKey } from "../utils/apiKey";

const DEMO = process.argv.includes("--demo");

function r2(n: number) {
  return Math.round(n * 100) / 100;
}

async function seedAdmin(): Promise<void> {
  const email = env.seed.email.toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) {
    console.log(`[seed] admin already exists → ${email}`);
    return;
  }
  await User.create({
    email,
    name: env.seed.name,
    passwordHash: await bcrypt.hash(env.seed.password, 12),
    role: "admin",
  });
  console.log(`[seed] admin created → ${email} / ${env.seed.password}`);
}

async function seedSettings(): Promise<void> {
  const s = await getSettings();
  console.log(`[seed] settings ready → ${s.companyName} (${s.currency})`);
}

async function seedDemo(): Promise<void> {
  const appsCount = await Application.countDocuments();
  if (appsCount > 0) {
    console.log("[seed] demo data already present — skipping");
    return;
  }

  // ── Applications ────────────────────────────────────────────────────────
  const keyA = generateApiKey();
  const appA = await Application.create({
    name: "Nimbus CRM",
    description: "Cloud CRM for small businesses",
    apiKeyHash: keyA.hash,
    apiKeyPrefix: keyA.prefix,
    webhookUrl: "",
    webhookSecret: "demo_webhook_secret_a",
    lastHeartbeatAt: new Date(Date.now() - 60_000),
    agentVersion: "1.0.0",
  });

  const keyB = generateApiKey();
  const appB = await Application.create({
    name: "Orbit Analytics",
    description: "Product analytics suite",
    apiKeyHash: keyB.hash,
    apiKeyPrefix: keyB.prefix,
    webhookUrl: "",
    webhookSecret: "demo_webhook_secret_b",
    lastHeartbeatAt: new Date(Date.now() - 12 * 60_000),
    agentVersion: "1.0.0",
  });

  const keyC = generateApiKey();
  const appC = await Application.create({
    name: "Pulse Helpdesk",
    description: "Ticketing & support portal",
    apiKeyHash: keyC.hash,
    apiKeyPrefix: keyC.prefix,
    webhookSecret: "demo_webhook_secret_c",
    // no heartbeat → shows as "offline" in monitoring
  });

  console.log("[seed] 3 applications created");
  console.log(`[seed]   API key ${appA.name}: ${keyA.plaintext}`);
  console.log(`[seed]   API key ${appB.name}: ${keyB.plaintext}`);
  console.log(`[seed]   API key ${appC.name}: ${keyC.plaintext}`);

  // ── Plans ───────────────────────────────────────────────────────────────
  const plans = await Plan.create([
    {
      applicationId: appA._id,
      name: "Nimbus Starter",
      code: "NIM-START",
      price: 29,
      billingCycle: "monthly",
      graceDays: 5,
      features: ["5 users", "10 GB storage", "Email support"],
      limits: { users: 5, storageGb: 10 },
    },
    {
      applicationId: appA._id,
      name: "Nimbus Pro",
      code: "NIM-PRO",
      price: 89,
      billingCycle: "monthly",
      graceDays: 7,
      features: ["25 users", "100 GB storage", "Priority support", "API access"],
      limits: { users: 25, storageGb: 100 },
    },
    {
      applicationId: appA._id,
      name: "Nimbus Enterprise",
      code: "NIM-ENT",
      price: 890,
      billingCycle: "annual",
      graceDays: 15,
      features: ["Unlimited users", "1 TB storage", "24/7 support", "SSO"],
      limits: { users: -1, storageGb: 1024 },
    },
    {
      applicationId: appB._id,
      name: "Orbit Basic",
      code: "ORB-BASIC",
      price: 49,
      billingCycle: "monthly",
      graceDays: 3,
      features: ["100k events/mo", "3 projects"],
      limits: { eventsPerMonth: 100000, projects: 3 },
    },
    {
      applicationId: appB._id,
      name: "Orbit Scale",
      code: "ORB-SCALE",
      price: 199,
      billingCycle: "monthly",
      graceDays: 10,
      features: ["5M events/mo", "Unlimited projects", "Data export"],
      limits: { eventsPerMonth: 5000000, projects: -1 },
    },
    {
      applicationId: appC._id,
      name: "Pulse Standard",
      code: "PUL-STD",
      price: 79,
      billingCycle: "monthly",
      graceDays: 7,
      features: ["3 agents", "Unlimited tickets"],
      limits: { agents: 3 },
    },
  ]);
  console.log(`[seed] ${plans.length} plans created`);

  // ── Clients ─────────────────────────────────────────────────────────────
  const clientData = [
    ["1792145876001", "Comercial Andes S.A.", "Andes", "info@andes.com", "Av. Amazonas 1234", "170150", "Quito", "Ecuador"],
    ["0992745861002", "Importadora Pacífico Cía. Ltda.", "Pacífico", "ventas@pacifico.ec", "Av. 9 de Octubre 456", "090150", "Guayaquil", "Ecuador"],
    ["1715487963003", "Servicios Tecnológicos Norte S.A.", "TechNorte", "contacto@technorte.io", "Calle Reina Victoria 210", "170250", "Quito", "Ecuador"],
    ["0925687412004", "Distribuidora El Sol Cía. Ltda.", "El Sol", "admin@elsol.ec", "Av. Leónidas Plaza 89", "090350", "Guayaquil", "Ecuador"],
    ["1723654897005", "Consultora Kimsa S.A.", "Kimsa", "hello@kimsa.ec", "Av. República del Salvador 432", "170350", "Quito", "Ecuador"],
    ["1104567890006", "Agricultora Sierra Verde S.A.", "Sierra Verde", "info@sierraverde.ec", "Vía a Cuenca Km 5", "110150", "Cuenca", "Ecuador"],
    ["0603987456007", "Textiles Manabí Cía. Ltda.", "Manabí Textiles", "ventas@manabitex.ec", "Av. 18 de Noviembre 77", "060150", "Portoviejo", "Ecuador"],
    ["1798765432008", "Corredores de Seguros Prima S.A.", "Prima", "contacto@primaseguros.ec", "Av. Eloy Alfaro 1500", "170550", "Quito", "Ecuador"],
  ];

  const clients = await Client.create(
    clientData.map(([ruc, name, trade, email, address, postal, city, country]) => ({
      rucOrCedula: ruc,
      businessName: name,
      tradeName: trade,
      email,
      phone: "+593 99 000 0000",
      address,
      postalCode: postal,
      city,
      country,
      status: "active",
    }))
  );
  console.log(`[seed] ${clients.length} clients created`);

  // ── Subscriptions + 6 months of invoice history ─────────────────────────
  const now = new Date();
  const planByName = (n: string) => plans.find((p) => p.name === n)!;

  const subSpecs: Array<{ client: number; plan: string; monthsAgo: number }> = [
    { client: 0, plan: "Nimbus Pro", monthsAgo: 6 },
    { client: 1, plan: "Nimbus Starter", monthsAgo: 5 },
    { client: 2, plan: "Orbit Scale", monthsAgo: 6 },
    { client: 3, plan: "Nimbus Pro", monthsAgo: 4 },
    { client: 4, plan: "Pulse Standard", monthsAgo: 3 },
    { client: 5, plan: "Orbit Basic", monthsAgo: 4 },
    { client: 6, plan: "Nimbus Starter", monthsAgo: 2 },
    { client: 7, plan: "Nimbus Enterprise", monthsAgo: 6 },
  ];

  // Spread billing days through the month so the revenue chart shows
  // payments in every calendar month (not all on the same day).
  const BILLING_DAYS = [4, 7, 10, 13, 16, 19, 23, 27];

  const settings = await getSettings();
  let invoicesCreated = 0;

  for (const spec of subSpecs) {
    const client = clients[spec.client];
    const plan = planByName(spec.plan);
    const billingDayOfMonth = BILLING_DAYS[spec.client % BILLING_DAYS.length];
    const startDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - spec.monthsAgo, billingDayOfMonth)
    );
    const billingDay = clampBillingDay(startDate);
    let nextInvoiceDate = new Date(startDate);

    const months = plan.billingCycle === "annual" ? 12 : plan.billingCycle === "quarterly" ? 3 : 1;

    const sub = await Subscription.create({
      clientId: client._id,
      planId: plan._id,
      applicationId: plan.applicationId,
      startDate,
      billingDay,
      nextInvoiceDate,
      status: "active",
    });

    // Generate invoices for every period that has already started (same rule
    // as the production cron: issue when nextInvoiceDate <= today).
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    while (nextInvoiceDate <= todayUtc) {
      const periodStart = new Date(nextInvoiceDate);
      const periodEnd = addMonthsClamped(periodStart, months);
      const dueDate = new Date(periodStart.getTime() + settings.invoiceDueDays * 86400000);
      const periodKey = `${String(sub._id)}:${periodStart.toISOString().slice(0, 10)}`;

      const item: InvoiceItem = {
        description: `${plan.name} (${plan.billingCycle}) — ${plan.code}`,
        quantity: 1,
        unitPrice: plan.price,
        amount: r2(plan.price),
      };
      const items = [item];
      const subtotal = item.amount;
      const tax = r2((subtotal * settings.invoiceTaxRate) / 100);
      const seq = await nextSequence(`invoice:${periodStart.getUTCFullYear()}`);

      // ~85% of invoices get paid (dashboard variety); the rest stay pending.
      const paid = Math.random() > 0.15;
      // Payment lands 2 days after issue, but never in the future.
      let paidAt = new Date(periodStart.getTime() + 2 * 86400000);
      if (paidAt > todayUtc) {
        const daysBack = Math.min(12, Math.max(0, Math.floor((todayUtc.getTime() - periodStart.getTime()) / 86400000)));
        paidAt = new Date(todayUtc.getTime() - Math.floor(Math.random() * (daysBack + 1)) * 86400000);
      }

      await Invoice.create({
        number: formatInvoiceNumber(settings.invoicePrefix, periodStart.getUTCFullYear(), seq),
        year: periodStart.getUTCFullYear(),
        clientId: client._id,
        applicationId: plan.applicationId,
        subscriptionId: sub._id,
        planId: plan._id,
        planName: plan.name,
        issueDate: periodStart,
        dueDate,
        periodStart,
        periodEnd,
        items,
        subtotal,
        taxRate: settings.invoiceTaxRate,
        tax,
        total: r2(subtotal + tax),
        currency: plan.currency,
        status: paid ? "paid" : "pending",
        paidAt: paid ? paidAt : undefined,
        paymentMethod: paid ? "transfer" : undefined,
        periodKey,
      });
      invoicesCreated += 1;
      nextInvoiceDate = periodEnd;
    }

    await Subscription.updateOne({ _id: sub._id }, { $set: { nextInvoiceDate } });
  }

  console.log(`[seed] ${subSpecs.length} subscriptions, ${invoicesCreated} invoices created`);
  console.log("[seed] demo data ready — log in and explore the dashboard");
}

async function main(): Promise<void> {
  await connectDb();
  try {
    await seedAdmin();
    await seedSettings();
    if (DEMO) await seedDemo();
    console.log("[seed] done");
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  console.error("[seed] failed:", err);
  process.exit(1);
});
