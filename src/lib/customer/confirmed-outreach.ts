import "server-only";
import { z } from "zod";
import { createHash } from "node:crypto";
import { withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import { demoAccountIds } from "./demo-accounts";
import { mergedAccountFilter } from "./account-merge-records";
import { onboardingReady } from "./onboarding";
export const confirmedOutreachInput = z
  .object({
    after: z.string().uuid().nullable().default(null),
    limit: z.number().int().min(1).max(50).default(20),
    email_confirmation: z.enum(["sent", "delivered"]).default("sent"),
    require_whatsapp: z.boolean().default(false),
  })
  .strict();
// Owner-confirmed business holds. Only one-way fingerprints belong in public source.
const businessHolds = new Set<string>([
  "3dabbcfca196ed2ea83a67b38fde29c3e233f83c89f5e38ba8648567597e4e74",
  "27730dee21afb2542476d79336c9fa3aca729890df19c2b550b17c087c185715",
  "d90ec93726aad4d921fe498a82b74e0e9c62d6b20e0670c0ed0b95f9a08aa1ef",
  "35bf4910996a86de637ef81408dbee693ab5d0c5a47f9a6f484847196602c196",
  "342753012598d11e61ecc0a648591357145eeddca1216e545f1a67cb63ab9c6a",
  "19ebce6082fec3c3f9bfba9f65a12e9083f692b048db1e590e985486e0e5492a",
]);
const businessDigest = (name: string) =>
  createHash("sha256")
    .update(
      "gyvft-outreach-business:" +
        name
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim(),
    )
    .digest("hex");
export async function confirmedOutreach(raw: unknown) {
  const input = confirmedOutreachInput.parse(raw ?? {});
  return withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    if (!(await onboardingReady(tx)))
      throw new AppError(
        "SETUP_REQUIRED",
        "Invitation tracking must be active before confirmed outreach can be reported.",
      );
    const [events] =
      await tx`SELECT to_regclass('gyvft_customer_events') IS NOT NULL AS ready`;
    if (!events.ready)
      throw new AppError(
        "SETUP_REQUIRED",
        "WhatsApp sent-mark storage is unavailable. No unverified contacts were returned.",
      );
    const rows = await tx`SELECT a.id,a.email,COALESCE(p.name,'') AS name,
      m.id AS mail_id,m.recipient,m.provider_id,m.accepted_at,m.delivered_at,
      w.id AS whatsapp_event_id,w.created_at AS whatsapp_sent_at,
      o.ready_at AS registered_at
      FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
      LEFT JOIN gyvft_customer_onboarding o ON o.account_id=a.id
      JOIN LATERAL (
        SELECT * FROM gyvft_customer_mail WHERE account_id=a.id AND kind='invitation' AND recipient=a.email
        ORDER BY created_at DESC,id DESC LIMIT 1
      ) m ON true
      LEFT JOIN LATERAL (
        SELECT id,created_at FROM gyvft_customer_events WHERE account_id=a.id AND event_type='message.sent'
        AND metadata->>'operation'='operations-whatsapp' AND metadata->>'code'='WHATSAPP_INTRO_SENT'
        ORDER BY created_at DESC,id DESC LIMIT 1
      ) w ON true
      WHERE a.is_active AND a.id<>ALL(${demoAccountIds}::uuid[])
      AND (${input.after}::uuid IS NULL OR a.id>${input.after}::uuid)
      AND m.state='accepted' AND m.provider_id IS NOT NULL AND length(m.provider_id)>0 AND m.accepted_at IS NOT NULL
      AND m.bounced_at IS NULL AND m.complained_at IS NULL AND m.suppressed_at IS NULL AND m.failed_at IS NULL
      AND (${input.email_confirmation}='sent' OR m.delivered_at IS NOT NULL)
      AND (NOT ${input.require_whatsapp} OR w.id IS NOT NULL)
      ${tx.unsafe(await mergedAccountFilter(tx))}
      ORDER BY a.id LIMIT ${input.limit + 1}`;
    const selected = rows.slice(0, input.limit),
      iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
    return {
      checked_at: new Date().toISOString(),
      confirmation_policy: {
        email: input.email_confirmation,
        whatsapp: whatsappPolicy(input.require_whatsapp),
      },
      customers: selected
        .filter((r) => !businessHolds.has(businessDigest(String(r.name))))
        .map((r) => ({
          customer_id: String(r.id),
          name: String(r.name),
          email: String(r.email),
          registered_at: iso(r.registered_at),
          email_confirmation: {
            status: r.delivered_at ? "delivered" : "accepted_by_provider",
            message_id: String(r.mail_id),
            provider_message_id: String(r.provider_id),
            recipient: String(r.recipient),
            sent_at: iso(r.accepted_at),
            delivered_at: iso(r.delivered_at),
          },
          whatsapp_confirmation: r.whatsapp_event_id
            ? {
                status: "sent_mark_recorded",
                event_id: String(r.whatsapp_event_id),
                recorded_at: iso(r.whatsapp_sent_at),
                source: "operations_sent_mark",
              }
            : null,
        })),
      excluded_businesses: selected.filter((r) =>
        businessHolds.has(businessDigest(String(r.name))),
      ).length,
      next_after:
        rows.length > input.limit ? String(selected.at(-1)!.id) : null,
      evidence_note:
        "Email sent means provider acceptance, not recipient acknowledgement. WhatsApp confirmation is an explicitly recorded Operations sent mark, not a delivery/read receipt. No contacts without the requested system evidence are included.",
    };
  });
}
function whatsappPolicy(required: boolean) {
  return required
    ? "recorded_introduction_required"
    : "include_recorded_status_if_available";
}
