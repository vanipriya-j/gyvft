import "server-only";
import { z } from "zod";
import type { Sql } from "postgres";
import { withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";

const codes = {
  introduction: "WHATSAPP_INTRO_SENT",
  signup: "WHATSAPP_SIGNUP_SENT",
} as const;
export async function outreachForAccounts(tx: Sql, accountIds: string[]) {
  const [ready] =
    await tx`SELECT to_regclass('gyvft_customer_events') IS NOT NULL AS ready`;
  if (!ready.ready || !accountIds.length) return [];
  const rows =
    await tx`SELECT account_id,metadata->>'code' AS code,max(created_at) AS marked_at
    FROM gyvft_customer_events WHERE account_id=ANY(${accountIds}::uuid[]) AND event_type='message.sent'
    AND metadata->>'operation'='operations-whatsapp' AND metadata->>'code'=ANY(${Object.values(codes)}::text[])
    GROUP BY account_id,metadata->>'code'`;
  return rows.map((r) => ({
    accountId: String(r.account_id),
    kind: r.code === codes.introduction ? "introduction" : "signup",
    markedAt: new Date(r.marked_at).toISOString(),
  }));
}
export async function markWhatsAppSent(raw: unknown) {
  const input = z
    .object({
      account_id: z.string().uuid(),
      kind: z.enum(["introduction", "signup"]),
      request_id: z.string().uuid(),
      confirm: z.literal(true),
    })
    .strict()
    .parse(raw);
  return withTransaction(async (tx) => {
    const [ready] =
      await tx`SELECT to_regclass('gyvft_customer_events') IS NOT NULL AS ready`;
    if (!ready.ready)
      throw new AppError(
        "SETUP_REQUIRED",
        "Customer event storage must be enabled through customer setup before saving sent marks.",
      );
    const [account] =
      await tx`SELECT id,is_active FROM gyvft_customer_accounts WHERE id=${input.account_id}::uuid FOR UPDATE`;
    if (!account?.is_active)
      throw new AppError(
        "NOT_FOUND",
        "This customer was merged or disabled. Refresh the customer list.",
      );
    const [receipt] =
      await tx`SELECT account_id,metadata FROM gyvft_customer_events WHERE id=${input.request_id}::uuid`;
    if (
      receipt &&
      (receipt.account_id !== input.account_id ||
        receipt.metadata.operation !== "operations-whatsapp" ||
        receipt.metadata.code !== codes[input.kind])
    )
      throw new AppError(
        "CONFLICT",
        "This action belongs to a different sent mark. Reopen the message and try again.",
      );
    const [existing] = (
      await outreachForAccounts(tx, [input.account_id])
    ).filter((r) => r.kind === input.kind);
    if (existing) return { kind: input.kind, markedAt: existing.markedAt };
    const [saved] =
      await tx`INSERT INTO gyvft_customer_events(id,event_type,account_id,request_id,metadata)
      VALUES(${input.request_id}::uuid,'message.sent',${input.account_id}::uuid,${input.request_id}::uuid,${tx.json({ operation: "operations-whatsapp", code: codes[input.kind] })}) RETURNING created_at`;
    return {
      kind: input.kind,
      markedAt: new Date(saved.created_at).toISOString(),
    };
  });
}
