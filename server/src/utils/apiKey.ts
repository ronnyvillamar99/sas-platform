import crypto from "crypto";

/**
 * API keys look like: sas_live_Ab3… (32 random bytes, base64url).
 * Only the SHA-256 hex digest is persisted — the plaintext exists solely in
 * the HTTP response that creates/rotates the key.
 */
const ENV_TAG = process.env.NODE_ENV === "production" ? "live" : "test";

export interface GeneratedKey {
  plaintext: string;
  hash: string;
  prefix: string;
}

export function generateApiKey(): GeneratedKey {
  const random = crypto.randomBytes(32).toString("base64url");
  const plaintext = `sas_${ENV_TAG}_${random}`;
  return {
    plaintext,
    hash: hashApiKey(plaintext),
    prefix: plaintext.slice(0, 12),
  };
}

export function hashApiKey(key: string): string {
  return crypto.createHash("sha256").update(key, "utf8").digest("hex");
}

/** HMAC used for outbound webhook signatures: sha256=<hex>. */
export function signWebhookPayload(secret: string, timestamp: number | string, rawBody: string): string {
  const mac = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `sha256=${mac}`;
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string | number,
  rawBody: string,
  signature: string,
  toleranceSeconds = 300
): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > toleranceSeconds) return false;
  const expected = signWebhookPayload(secret, ts, rawBody);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature ?? "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
