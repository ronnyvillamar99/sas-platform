import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from "mongoose";

/** Singleton settings document (company data, invoice numbering, tax). */
const settingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "global" },
    companyName: { type: String, default: "My Company" },
    companyRuc: { type: String, default: "" },
    companyAddress: { type: String, default: "" },
    currency: { type: String, default: "USD", uppercase: true },
    invoicePrefix: { type: String, default: "FAC" },
    invoiceTaxRate: { type: Number, default: 0, min: 0, max: 100 },
    invoiceDueDays: { type: Number, default: 5, min: 0, max: 60 },
  },
  { timestamps: true }
);

export type SettingsAttrs = InferSchemaType<typeof settingSchema>;
export type SettingsDoc = HydratedDocument<SettingsAttrs>;
export const Settings = model<SettingsAttrs>("Setting", settingSchema) as Model<SettingsAttrs>;

/** Per-year atomic counter for invoice numbering. */
const counterSchema = new Schema({
  key: { type: String, required: true, unique: true }, // e.g. "invoice:2026"
  seq: { type: Number, default: 0 },
});

export type CounterDoc = InferSchemaType<typeof counterSchema>;
export const Counter = model<CounterDoc>("Counter", counterSchema) as Model<CounterDoc>;

/** Atomically returns the next sequence for `key` (safe under concurrency). */
export async function nextSequence(key: string): Promise<number> {
  const doc = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  ).lean();
  return doc?.seq ?? 1;
}

export async function getSettings(): Promise<SettingsDoc> {
  const existing = await Settings.findOne({ key: "global" });
  if (existing) return existing;
  return Settings.create({ key: "global" });
}
