/** Shared API types (mirror of docs/API.md). */

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "operator";
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

export interface Client {
  _id: string;
  rucOrCedula: string;
  externalId?: string;
  businessName: string;
  tradeName?: string;
  email?: string;
  phone?: string;
  address: string;
  postalCode: string;
  city?: string;
  country?: string;
  notes?: string;
  status: "active" | "inactive" | "archived";
  createdAt: string;
}

export type BillingCycle = "monthly" | "quarterly" | "semiannual" | "annual";

export interface Plan {
  _id: string;
  applicationId: string | { _id: string; name: string };
  name: string;
  code: string;
  description?: string;
  price: number;
  currency: string;
  billingCycle: BillingCycle;
  graceDays: number;
  trialDays: number;
  features: string[];
  limits?: Record<string, number>;
  status: "active" | "archived";
  subscriptionCount?: number;
}

export type AppHealth = "online" | "degraded" | "offline";

export interface Application {
  _id: string;
  name: string;
  description?: string;
  apiKeyPrefix?: string;
  webhookUrl?: string;
  status: "active" | "disabled";
  lastHeartbeatAt?: string | null;
  agentVersion?: string;
  appVersion?: string;
  health?: AppHealth;
  planCount?: number;
  activeSubscriptions?: number;
  mrr?: number;
  totalRevenue?: number;
  createdAt: string;
}

export type SubscriptionStatus = "active" | "grace" | "suspended" | "cancelled";

export interface Subscription {
  _id: string;
  clientId:
    | string
    | { _id: string; businessName: string; rucOrCedula: string; email?: string; status: string };
  planId: string | { _id: string; name: string; code: string; price: number; currency: string; billingCycle: BillingCycle; graceDays: number };
  applicationId: string | { _id: string; name: string };
  startDate: string;
  billingDay: number;
  nextInvoiceDate: string;
  status: SubscriptionStatus;
  suspendReason?: string;
  suspendedAt?: string;
  cancelledAt?: string;
  createdAt: string;
}

export type InvoiceStatus = "pending" | "paid" | "overdue" | "cancelled";

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface Invoice {
  _id: string;
  number: string;
  year: number;
  clientId: string | { _id: string; businessName: string; rucOrCedula: string };
  applicationId: string | { _id: string; name: string };
  subscriptionId: string;
  planName: string;
  issueDate: string;
  dueDate: string;
  periodStart: string;
  periodEnd: string;
  items: InvoiceItem[];
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  currency: string;
  status: InvoiceStatus;
  paidAt?: string;
  paymentMethod?: string;
}

export interface Settings {
  companyName: string;
  companyRuc: string;
  companyAddress: string;
  currency: string;
  invoicePrefix: string;
  invoiceTaxRate: number;
  invoiceDueDays: number;
}

export interface DashboardStats {
  revenue: {
    thisMonth: number;
    lastMonth: number;
    thisYear: number;
    mrr: number;
    growthPct: number;
  };
  clients: { total: number; active: number; newThisMonth: number };
  subscriptions: { active: number; grace: number; suspended: number; cancelled: number };
  invoices: { pending: number; paid: number; overdue: number; overdueAmount: number };
  revenueByMonth: Array<{ month: string; revenue: number }>;
  applications: Array<{
    id: string;
    name: string;
    health: AppHealth;
    lastHeartbeatAt: string | null;
    activeSubscriptions: number;
    mrr: number;
    revenue30d: number;
    uptimePct: number;
    agentVersion?: string | null;
    status: string;
  }>;
  recentInvoices: Invoice[];
  recentActivity: Array<{
    _id: string;
    type: string;
    message?: string;
    createdAt: string;
    clientId?: { businessName: string } | string;
    applicationId?: { name: string } | string;
    metadata?: Record<string, unknown>;
  }>;
}
