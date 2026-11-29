import { Schema, model, type InferSchemaType, type Model } from "mongoose";

/**
 * A customer (person or company). RUC/CÉDULA is unique and is one of the
 * accepted identifiers used by the integrations API.
 *
 * `externalId` is YOUR application's own code for this business (e.g. the
 * ISP "negocio" ID like `NEG-1042`). It is also a valid identifier for the
 * integrations API (access checks, suspension, business lookup).
 */
const clientSchema = new Schema(
  {
    rucOrCedula: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    externalId: { type: String, trim: true, index: true }, // unique case-insensitively (checked in routes)
    businessName: { type: String, required: true, trim: true }, // razón social
    tradeName: { type: String, trim: true }, // nombre comercial
    email: { type: String, trim: true, lowercase: true, index: true },
    phone: { type: String, trim: true },
    address: { type: String, required: true, trim: true },
    postalCode: { type: String, required: true, trim: true },
    city: { type: String, trim: true },
    country: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true },
    status: { type: String, enum: ["active", "inactive", "archived"], default: "active", index: true },
  },
  { timestamps: true }
);

export type ClientDoc = InferSchemaType<typeof clientSchema>;
export const Client = model<ClientDoc>("Client", clientSchema) as Model<ClientDoc>;
