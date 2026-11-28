import cron from "node-cron";
import { env } from "../config/env";
import { generateDueInvoices } from "../services/invoice";
import { enforceGracePeriods } from "../services/suspension";

/**
 * Daily billing job (default 00:05 UTC, configurable):
 *   1. generate invoices for subscriptions whose billing day is due;
 *   2. enforce grace periods → suspend services that exceeded `graceDays`.
 */
export function registerJobs(): void {
  const schedule = `${env.cron.minute} ${env.cron.hour} * * *`;

  cron.schedule(schedule, () => {
    void runBillingCycle("cron");
  });

  // eslint-disable-next-line no-console
  console.log(`[jobs] billing cycle scheduled: "${schedule}" (UTC)`);
}

export async function runBillingCycle(source: string): Promise<void> {
  // eslint-disable-next-line no-console
  console.log(`[jobs] billing cycle started (${source})`);
  try {
    const gen = await generateDueInvoices();
    // eslint-disable-next-line no-console
    console.log(`[jobs] invoices → created: ${gen.created}, skipped: ${gen.skipped}`);
    if (gen.errors.length) console.error("[jobs] invoice errors:", gen.errors);

    const susp = await enforceGracePeriods();
    // eslint-disable-next-line no-console
    console.log(
      `[jobs] grace check → checked: ${susp.checked}, grace: ${susp.movedToGrace}, suspended: ${susp.suspended}`
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[jobs] billing cycle failed:", err);
  }
}
