import "server-only";
import { z } from "zod";
import type { Sql } from "postgres";
import { withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import type { OperationsActor } from "@/lib/operations/model";
import { isDemoAccount } from "./demo-accounts";
import { mergedAccountFilter } from "./account-merge-records";
import { onboardingReady } from "./onboarding";
import { callOrderDetails } from "./call-outreach-orders";
import {
  callTemplate,
  callOutcome,
  followupDue,
  feedbackWindow,
  callScript,
  templateOutcomes,
  type CallOutreach,
  type CallHistory,
} from "./call-outreach-model";

const operation = "operations-call-outreach";
export const callReadInput = z
  .object({ account_id: z.string().uuid(), template: callTemplate })
  .strict();
export const callSaveInput = callReadInput
  .extend({
    request_id: z.string().uuid(),
    basis: z.string().min(1).max(100),
    outcome: callOutcome,
    notes: z.string().trim().max(3000).default(""),
    confirm: z.literal(true),
  })
  .strict()
  .refine(
    (v) =>
      v.outcome === "note"
        ? v.notes.length > 0
        : templateOutcomes[v.template].includes(v.outcome),
    "Choose an outcome for this template, or write a note.",
  );
async function base(tx: Sql, accountId: string) {
  const [events] =
    await tx`SELECT to_regclass('gyvft_customer_events') IS NOT NULL AS ready`;
  if (!events.ready)
    throw new AppError(
      "SETUP_REQUIRED",
      "Customer activity storage must be active to record outreach.",
    );
  const [account] =
    await tx`SELECT a.id,a.email,COALESCE(p.name,'') AS name,to_jsonb(a)->>'shopify_customer_id' AS shopify_id
    FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
    WHERE a.id=${accountId}::uuid AND a.is_active ${tx.unsafe(await mergedAccountFilter(tx))}`;
  if (!account || isDemoAccount(accountId))
    throw new AppError(
      "NOT_FOUND",
      "Outreach is available for active customer accounts. Refresh the customer list.",
    );
  const [reward] =
    await tx`SELECT to_regclass('gyvft_reward_wallets') IS NOT NULL AS ready`;
  const wallets = reward.ready
    ? await tx`SELECT customer_id FROM gyvft_reward_wallets WHERE account_id=${accountId}::uuid OR (account_id IS NULL AND email=${account.email})`
    : [];
  const ids = [
    ...new Set([
      ...(account.shopify_id ? [String(account.shopify_id)] : []),
      ...wallets.map((w) => String(w.customer_id)),
    ]),
  ].sort();
  let mail: { id: string; sentAt: string } | null = null;
  let registered = false;
  if (await onboardingReady(tx)) {
    const [latest] =
      await tx`SELECT state,provider_id,accepted_at,bounced_at,complained_at,suppressed_at,failed_at FROM gyvft_customer_mail
      WHERE account_id=${accountId}::uuid AND recipient=${account.email} AND kind='invitation' ORDER BY created_at DESC,id DESC LIMIT 1`;
    if (
      latest?.state === "accepted" &&
      latest.provider_id &&
      latest.accepted_at &&
      !latest.bounced_at &&
      !latest.complained_at &&
      !latest.suppressed_at &&
      !latest.failed_at
    ) {
      const [first] =
        await tx`SELECT id,accepted_at FROM gyvft_customer_mail WHERE account_id=${accountId}::uuid AND recipient=${account.email} AND kind='invitation'
        AND state='accepted' AND provider_id IS NOT NULL AND length(provider_id)>0 AND accepted_at IS NOT NULL
        AND bounced_at IS NULL AND complained_at IS NULL AND suppressed_at IS NULL AND failed_at IS NULL ORDER BY accepted_at,id LIMIT 1`;
      if (first)
        mail = {
          id: String(first.id),
          sentAt: new Date(first.accepted_at).toISOString(),
        };
    }
    const [ready] =
      await tx`SELECT ready_at FROM gyvft_customer_onboarding WHERE account_id=${accountId}::uuid`;
    registered = !!ready?.ready_at;
  }
  const [wa] =
    await tx`SELECT id FROM gyvft_customer_events WHERE account_id=${accountId}::uuid AND event_type='message.sent'
    AND metadata->>'operation'='operations-whatsapp' AND metadata->>'code'='WHATSAPP_INTRO_SENT' LIMIT 1`;
  return {
    id: accountId,
    email: String(account.email),
    name: String(account.name),
    ids,
    mail,
    registered,
    whatsapp: !!wa,
  };
}
async function history(tx: Sql, accountId: string): Promise<CallHistory[]> {
  const rows =
    await tx`SELECT id,metadata,created_at FROM gyvft_customer_events WHERE account_id=${accountId}::uuid AND event_type='message.sent'
    AND metadata->>'operation'=${operation} AND metadata->>'code'='CALL_OUTCOME_RECORDED' ORDER BY created_at DESC,id DESC LIMIT 10`;
  return rows.flatMap((r) => {
    const m = r.metadata;
    const t = callTemplate.safeParse(m.template),
      o = callOutcome.safeParse(m.outcome);
    return t.success && o.success
      ? [
          {
            id: String(r.id),
            template: t.data,
            outcome: o.data,
            recordedAt: new Date(r.created_at).toISOString(),
            operator: String(m.operator_name || "Operations"),
            basis: String(m.basis),
            notes: typeof m.notes === "string" ? m.notes : "",
          },
        ]
      : [];
  });
}
function initialAvailability(
  mail: { id: string; sentAt: string } | null,
  now: number,
) {
  const due = followupDue(mail?.sentAt || null, now);
  return {
    eligible: !!due?.eligible,
    dueAt: due?.dueAt || null,
    reason: !mail
      ? "No confirmed invitation email was found for this customer’s current email address."
      : due?.eligible
        ? null
        : "Suggested follow-up: four days after the first invitation email. You can still record a call that has already happened.",
  };
}
async function callContext(raw: unknown, actor: OperationsActor) {
  const input = callReadInput.parse(raw);
  const initial = await withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    return {
      account: await base(tx, input.account_id),
      history: await history(tx, input.account_id),
    };
  });
  const now = Date.now(),
    a = initial.account;
  const availability = initialAvailability(a.mail, now);
  const result: CallOutreach = {
    template: input.template,
    eligible: false,
    canRecord: input.template === "initial_followup",
    reason: null,
    basis: null,
    dueAt: null,
    emailSentAt: a.mail?.sentAt || null,
    products: [],
    purchaseWarning: null,
    order: null,
    script: "",
    history: initial.history,
  };
  const identity = JSON.stringify([a.email, a.ids]);
  if (input.template === "initial_followup") {
    Object.assign(result, availability, {
      basis: a.mail?.id || `account:${a.id}`,
    });
  }
  try {
    const details = await callOrderDetails(a.email, a.ids, input.template, now);
    result.products = details.products;
    result.order = details.order;
    if (details.truncated)
      result.purchaseWarning = "Some additional items are not shown.";
  } catch {
    if (input.template === "order_feedback")
      result.purchaseWarning =
        "Aarla order details could not be confirmed. Retry to load a recent delivery. The text below is a template preview.";
    else
      result.purchaseWarning =
        "Previous purchases could not be loaded. The script does not mention a product. Retry to check purchases.";
  }
  if (input.template === "order_feedback") {
    result.eligible = !!result.order;
    result.canRecord = !!result.order;
    result.reason = result.order
      ? null
      : result.purchaseWarning || "No recent orders delivered 1–7 days ago.";
    result.basis = result.order?.id || null;
  }
  result.script = callScript({
    template: input.template,
    name: a.name,
    caller:
      actor.username === "kalai"
        ? "Kalaivani"
        : actor.kind === "user"
          ? actor.name
          : "Kalaivani",
    products: result.products,
    whatsapp: a.whatsapp,
    email: !!a.mail,
    registered: a.registered,
    order: result.order,
  });
  return { result, identity };
}
export async function customerCallOutreach(
  raw: unknown,
  actor: OperationsActor,
): Promise<CallOutreach> {
  return (await callContext(raw, actor)).result;
}
function sameReceipt(
  metadata: Record<string, unknown>,
  input: z.infer<typeof callSaveInput>,
  actor: OperationsActor,
) {
  return (
    metadata.operation === operation &&
    metadata.code === "CALL_OUTCOME_RECORDED" &&
    metadata.template === input.template &&
    metadata.outcome === input.outcome &&
    metadata.basis === input.basis &&
    (metadata.notes || "") === input.notes &&
    metadata.operator_id === actor.id &&
    metadata.operator_username === actor.username
  );
}
export async function recordCustomerCall(raw: unknown, actor: OperationsActor) {
  const input = callSaveInput.parse(raw);
  // Resolve exact retries before the delivery window can expire or a customer logs in.
  const receipt = await withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    await base(tx, input.account_id);
    const [r] =
      await tx`SELECT account_id,metadata,created_at FROM gyvft_customer_events WHERE id=${input.request_id}::uuid`;
    if (
      r &&
      (r.account_id !== input.account_id ||
        !sameReceipt(r.metadata, input, actor))
    )
      throw new AppError(
        "CONFLICT",
        "This outcome key was used for another action. Reopen Outreach.",
      );
    return r
      ? { recordedAt: new Date(r.created_at).toISOString(), replayed: true }
      : null;
  });
  if (receipt) return receipt;
  // Native reads happen outside database transactions and are checked again at save.
  const context =
    input.template === "order_feedback" && input.outcome !== "note"
      ? await callContext(
          { account_id: input.account_id, template: input.template },
          actor,
        )
      : null;
  if (
    context &&
    (!context.result.eligible || context.result.basis !== input.basis)
  )
    throw new AppError(
      "CONFLICT",
      "The recent order changed or is outside the feedback window. Reload Outreach.",
    );
  return withTransaction(async (tx) => {
    const [locked] =
      await tx`SELECT id FROM gyvft_customer_accounts WHERE id=${input.account_id}::uuid AND is_active FOR UPDATE`;
    if (!locked)
      throw new AppError("NOT_FOUND", "This customer is no longer active.");
    const a = await base(tx, input.account_id);
    if (
      context &&
      (context.identity !== JSON.stringify([a.email, a.ids]) ||
        !context.result.order ||
        !feedbackWindow(context.result.order.deliveredAt, Date.now()))
    )
      throw new AppError(
        "CONFLICT",
        "Customer or delivery details changed. Reload Outreach.",
      );
    const due = initialAvailability(a.mail, Date.now());
    if (input.outcome === "note" && input.basis !== `account:${a.id}`)
      throw new AppError(
        "CONFLICT",
        "This note belongs to a different customer.",
      );
    if (
      input.template === "initial_followup" &&
      input.outcome !== "note" &&
      (a.mail?.id || `account:${a.id}`) !== input.basis
    )
      throw new AppError(
        "CONFLICT",
        "The invitation changed. Reload Outreach before saving this call.",
      );
    const metadata = {
      operation,
      code: "CALL_OUTCOME_RECORDED",
      template: input.template,
      template_version: 2,
      outcome: input.outcome,
      basis: input.basis,
      notes: input.notes,
      followup_due_at: input.template === "initial_followup" ? due.dueAt : null,
      operator_id: actor.id,
      operator_username: actor.username,
      operator_name: actor.name,
    };
    await tx`INSERT INTO gyvft_customer_events(id,event_type,account_id,request_id,metadata) VALUES(${input.request_id}::uuid,'message.sent',${input.account_id}::uuid,${input.request_id}::uuid,${tx.json(metadata)}) ON CONFLICT(id) DO NOTHING`;
    const [saved] =
      await tx`SELECT account_id,metadata,created_at FROM gyvft_customer_events WHERE id=${input.request_id}::uuid`;
    if (
      !saved ||
      saved.account_id !== input.account_id ||
      !sameReceipt(saved.metadata, input, actor)
    )
      throw new AppError(
        "CONFLICT",
        "This outcome key was used for another action. Reopen Outreach.",
      );
    return {
      recordedAt: new Date(saved.created_at).toISOString(),
      replayed: false,
    };
  });
}
