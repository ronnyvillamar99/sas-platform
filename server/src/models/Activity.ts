import { Schema, model, type InferSchemaType, type Model } from "mongoose";

/**
 * Activity / audit log: dashboard feed + everything the integrations API
 * reports through `POST /integrations/events`.
 */
const activitySchema = new Schema(
  {
    type: {
      type: String,
      required: true,
      index: true,
      // system events
      enum: [
        "invoice.created",
        "invoice.paid",
        "invoice.overdue",
        "invoice.cancelled",
        "subscription.created",
        "subscription.suspended",
        "subscription.resumed",
        "subscription.cancelled",
        "client.created",
        "client.updated",
        "application.created",
        "application.key_rotated",
        "application.heartbeat",
        "app.event",
        "auth.login",
        "auth.login_failed",
      ],
    },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", index: true },
    clientId: { type: Schema.Types.ObjectId, ref: "Client", index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    message: { type: String, trim: true },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

activitySchema.index({ createdAt: -1 });

export type ActivityDoc = InferSchemaType<typeof activitySchema>;
export const Activity = model<ActivityDoc>("Activity", activitySchema) as Model<ActivityDoc>;

/** Fire-and-forget logger — never lets the caller fail. */
export async function logActivity(entry: {
  type: ActivityDoc["type"];
  applicationId?: unknown;
  clientId?: unknown;
  userId?: unknown;
  message?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await Activity.create(entry as ActivityDoc);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[activity] failed to persist:", err);
  }
}
