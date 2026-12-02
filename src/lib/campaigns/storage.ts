import "server-only";
import type { Sql } from "postgres";
export async function campaignStorageReady(sql: Sql) {
  const [r] =
    await sql`SELECT to_regclass('gyvft_customer_campaigns') IS NOT NULL AND to_regclass('gyvft_campaign_recipients') IS NOT NULL AND to_regclass('gyvft_campaign_mail_batches') IS NOT NULL AS ready`;
  return !!r?.ready;
}
