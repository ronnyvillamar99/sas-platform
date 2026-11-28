import { Schema, model, type InferSchemaType, type Model } from "mongoose";

/**
 * An external application connected to the platform. Holds the (hashed) API
 * key the app uses to talk to the integrations API, plus webhook settings.
 */
const applicationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, trim: true },
    apiKeyHash: { type: String, unique: true, sparse: true, index: true },
    apiKeyPrefix: { type: String, trim: true },
    webhookUrl: { type: String, trim: true },
    webhookSecret: { type: String },
    status: { type: String, enum: ["active", "disabled"], default: "active", index: true },
    lastHeartbeatAt: { type: Date },
    agentVersion: { type: String },
    appVersion: { type: String },
    lastMetrics: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

export type ApplicationDoc = InferSchemaType<typeof applicationSchema>;
export const Application = model<ApplicationDoc>("Application", applicationSchema) as Model<ApplicationDoc>;

/** Heartbeat windows used to derive the health badge shown in the dashboard. */
export const HEARTBEAT_ONLINE_MS = 5 * 60 * 1000; // < 5 min  → online
export const HEARTBEAT_DEGRADED_MS = 30 * 60 * 1000; // < 30 min → degraded

export type AppHealth = "online" | "degraded" | "offline";

export function deriveHealth(lastHeartbeatAt?: Date | null): AppHealth {
  if (!lastHeartbeatAt) return "offline";
  const age = Date.now() - new Date(lastHeartbeatAt).getTime();
  if (age < HEARTBEAT_ONLINE_MS) return "online";
  if (age < HEARTBEAT_DEGRADED_MS) return "degraded";
  return "offline";
}
