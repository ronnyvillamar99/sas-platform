import type { Types } from "mongoose";
import { Application } from "../models/Application";
import { signWebhookPayload } from "../utils/apiKey";

export type WebhookEvent =
  | "invoice.created"
  | "invoice.paid"
  | "invoice.overdue"
  | "subscription.suspended"
  | "subscription.resumed"
  | "subscription.cancelled"
  | "businesses.sync_requested";

export interface WebhookResult {
  event: WebhookEvent;
  delivered: boolean;
  status?: number;
  error?: string;
}

const RETRY_DELAYS_MS = [0, 60_000, 300_000]; // immediate, +1 min, +5 min
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Signs and POSTs `event` to the application's `webhookUrl`.
 * Delivery is best-effort: failures are logged and retried 3× with backoff.
 * Returns `true` if any attempt succeeded (or the app has no webhook configured).
 */
export async function dispatchWebhooks(
  applicationId: Types.ObjectId | string,
  event: WebhookEvent,
  payload: Record<string, unknown>
): Promise<WebhookResult[]> {
  const app = await Application.findById(applicationId).lean();
  if (!app?.webhookUrl) return [{ event, delivered: true }];

  const body = JSON.stringify({
    event,
    timestamp: new Date().toISOString(),
    data: payload,
  });
  const ts = Math.floor(Date.now() / 1000);
  const signature = app.webhookSecret ? signWebhookPayload(app.webhookSecret, ts, body) : "";

  const results: WebhookResult[] = [];
  for (const delay of RETRY_DELAYS_MS) {
    if (delay > 0) await sleep(delay);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      const res = await fetch(app.webhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "SAS-Platform-Webhook/1.0",
          "x-sas-event": event,
          "x-sas-timestamp": String(ts),
          "x-sas-signature": signature,
        },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ok = res.ok;
      results.push({ event, delivered: ok, status: res.status });
      if (ok) return results;
    } catch (err) {
      results.push({
        event,
        delivered: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  // eslint-disable-next-line no-console
  console.error(`[webhook] delivery failed for ${event} → ${app.webhookUrl}`);
  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
