import "server-only";
import { campaignStorageReady } from "@/lib/campaigns/storage";
import { z } from "zod";
import { getSql } from "@/lib/database/client";
import { onboardingReady } from "./onboarding";
const eventSchema = z.object({
  type: z.string(),
  created_at: z.string().datetime(),
  data: z.object({
    email_id: z.string().min(1).max(200),
    to: z.array(z.string().max(254)).max(20),
    tags: z.record(z.string()).optional(),
  }),
});
const fields: Record<string, string> = {
  "email.sent": "accepted_at",
  "email.delivered": "delivered_at",
  "email.opened": "opened_at",
  "email.clicked": "clicked_at",
  "email.bounced": "bounced_at",
  "email.complained": "complained_at",
  "email.suppressed": "suppressed_at",
  "email.delivery_delayed": "delayed_at",
  "email.failed": "failed_at",
};
/** Only authenticated provider callbacks reach this function. Discard URLs, IPs, UA and raw provider payloads. */
export async function saveCustomerMailEvent(raw: unknown) {
  const event = eventSchema.safeParse(raw);
  if (!event.success || !fields[event.data.type]) return;
  const { type, created_at: at, data } = event.data;
  const id = z.string().uuid().safeParse(data.tags?.gyvft_mail);
  const sql = getSql();
  if (!(await onboardingReady(sql))) throw Error("Onboarding setup is pending");
  const column = sql.unsafe(fields[type]); // Server-owned allowlist, never request text.
  await sql`UPDATE gyvft_customer_mail SET ${column}=LEAST(${column},${at}::timestamptz),provider_id=COALESCE(provider_id,${data.email_id})
    WHERE (provider_id=${data.email_id} OR (id=${id.success ? id.data : null}::uuid AND provider_id IS NULL))
    AND recipient=ANY(${data.to.map((email) => email.toLowerCase())}::text[])
    AND ${at}::timestamptz <= now()+interval '5 minutes'`;
  if (await campaignStorageReady(sql)) {
    const campaignId = z.string().uuid().safeParse(data.tags?.gyvft_campaign);
    await sql`UPDATE gyvft_campaign_recipients SET ${column}=LEAST(${column},${at}::timestamptz),provider_id=COALESCE(provider_id,${data.email_id})
      WHERE (provider_id=${data.email_id} OR (id=${campaignId.success ? campaignId.data : null}::uuid AND provider_id IS NULL))
      AND batch_id IS NOT NULL AND recipient=ANY(${data.to.map((email) => email.toLowerCase())}::text[]) AND ${at}::timestamptz<=now()+interval '5 minutes'`;
  }
}
