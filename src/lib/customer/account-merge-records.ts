import "server-only";
import type { Sql } from "postgres";
export const mergeOperation = "customer-email-merge";
/** Historical rows remain private and auditable; merged duplicates leave active directories. */
export async function mergedAccountFilter(tx: Sql) {
  const [ready] =
    await tx`SELECT to_regclass('gyvft_customer_events') IS NOT NULL AS ready`;
  return ready?.ready
    ? "AND NOT EXISTS(SELECT 1 FROM gyvft_customer_events m WHERE m.event_type='setup.completed' AND m.request_id=a.id AND m.metadata->>'operation'='customer-email-merge' AND m.metadata->>'code'='CUSTOMER_EMAIL_MERGED')"
    : "";
}
