import { Schema, model, type InferSchemaType, type Model } from "mongoose";

export const INVOICE_STATUSES = ["pending", "paid", "overdue", "cancelled"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

const invoiceItemSchema = new Schema<InvoiceItem>(
  {
    description: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0 },
    unitPrice: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

/**
 * One invoice per subscription per billing period. `number` is sequential per
 * calendar year: FAC-2026-0001.
 */
const invoiceSchema = new Schema(
  {
    number: { type: String, required: true, unique: true, index: true },
    year: { type: Number, required: true, index: true },
    clientId: { type: Schema.Types.ObjectId, ref: "Client", required: true, index: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", required: true, index: true },
    subscriptionId: { type: Schema.Types.ObjectId, ref: "Subscription", required: true, index: true },
    planId: { type: Schema.Types.ObjectId, ref: "Plan", required: true },
    planName: { type: String, required: true },
    issueDate: { type: Date, required: true, index: true },
    dueDate: { type: Date, required: true, index: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    items: { type: [invoiceItemSchema], required: true },
    subtotal: { type: Number, required: true, min: 0 },
    taxRate: { type: Number, required: true, min: 0, max: 100 },
    tax: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: "USD", uppercase: true },
    status: { type: String, enum: INVOICE_STATUSES, default: "pending", index: true },
    paidAt: { type: Date },
    paymentMethod: { type: String },
    /** Guards against double-generation for the same period (unique per subscription). */
    periodKey: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

invoiceSchema.index({ clientId: 1, issueDate: -1 });
invoiceSchema.index({ status: 1, dueDate: 1 });

export type InvoiceDoc = InferSchemaType<typeof invoiceSchema> & { items: InvoiceItem[] };
export const Invoice = model<InvoiceDoc>("Invoice", invoiceSchema) as Model<InvoiceDoc>;

/** Sequential invoice number: `FAC-2026-0001`. */
export function formatInvoiceNumber(prefix: string, year: number, seq: number): string {
  return `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
}
