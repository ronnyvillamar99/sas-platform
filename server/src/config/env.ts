import dotenv from "dotenv";

dotenv.config();

function str(key: string, fallback?: string): string {
  const v = process.env[key] ?? fallback;
  if (v === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return v;
}

export const env = {
  nodeEnv: str("NODE_ENV", "development"),
  port: Number(str("PORT", "4000")),
  clientUrl: str("CLIENT_URL", "http://localhost:5173"),
  mongodbUri: str("MONGODB_URI", "mongodb://127.0.0.1:27017/sas_platform"),

  jwt: {
    accessSecret: str("JWT_ACCESS_SECRET", "dev-access-secret-change-me-0123456789"),
    refreshSecret: str("JWT_REFRESH_SECRET", "dev-refresh-secret-change-me-0123456789"),
    accessTtl: str("JWT_ACCESS_TTL", "15m"),
    refreshTtl: str("JWT_REFRESH_TTL", "7d"),
  },

  seed: {
    email: str("SEED_ADMIN_EMAIL", "admin@sas.local"),
    password: str("SEED_ADMIN_PASSWORD", "ChangeMe123!"),
    name: str("SEED_ADMIN_NAME", "SAS Administrator"),
  },

  rateLimit: {
    windowMs: Number(str("RATE_LIMIT_WINDOW_MS", "60000")),
    max: Number(str("RATE_LIMIT_MAX", "300")),
    integrationMax: Number(str("INTEGRATION_RATE_LIMIT_MAX", "120")),
  },

  cron: {
    hour: Number(str("INVOICE_CRON_HOUR", "0")),
    minute: Number(str("INVOICE_CRON_MINUTE", "5")),
  },

  get isProd(): boolean {
    return this.nodeEnv === "production";
  },
} as const;
