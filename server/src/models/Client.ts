import { Schema, model, type InferSchemaType, type Model } from "mongoose";

/**
 * A customer (person or company). RUC/CÉDULA is unique and is one of the
 * accepted identifiers used by the integrations API.
 *
 * `externalId` is YOUR application's own code for this business — typically
 * your DB primary key: a UUID (`550e8400-e29b-41d4-a716-446655440000`),
 * ULID, prefixed id (`org_01H…`) or a friendly code (`NEG-1042`).
 * Up to 128 chars, matched case-insensitively, and accepted everywhere the
 * integrations API asks for an `identifier` (access, suspension, lookup).
 *
 * `syncedApps` lists the applications that have registered this business
 * (via bulk sync or subscription) — it scopes `GET /integrations/businesses`.
 */
const clientSchema = new Schema(
  {
    rucOrCedula: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    externalId: { type: String, trim: true, maxlength: 128, index: true }, // unique case-insensitively (checked in routes)
    businessName: { type: String, required: true, trim: true }, // razón social
    tradeName: { type: String, trim: true }, // nombre comercial
    email: { type: String, trim: true, lowercase: true, index: true },
    phone: { type: String, trim: true },
    address: { type: String, trim: true, default: "" },
    postalCode: { type: String, trim: true, default: "" },
    city: { type: String, trim: true },
    country: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true },
    status: { type: String, enum: ["active", "inactive", "archived"], default: "active", index: true },
    /** Applications that know this business (sync/subscription registry). */
    syncedApps: { type: [{ type: Schema.Types.ObjectId, ref: "Application" }], default: [], index: true },
  },
  { timestamps: true }
);

export type ClientDoc = InferSchemaType<typeof clientSchema>;
export const Client = model<ClientDoc>("Client", clientSchema) as Model<ClientDoc>;
