import {
  rolloutInvitationStatus,
  rolloutInvitationPreview,
  enableRolloutInvitations,
  pauseRolloutInvitations,
  processRolloutInvitations,
  invitationAutomationInput,
} from "@/lib/customer/rollout-invitations";
import { operationsHandler } from "@/lib/operations/access";
import {
  clientRolloutStatus,
  beginClientRollout,
  scanClientRollout,
  processClientRollout,
  clientRolloutReport,
} from "@/lib/rewards/client-rollout";
import {
  zeroRewardCandidates,
  previewZeroRewardAccount,
} from "@/lib/rewards/zero-repair";
import { applyPilotCustomer } from "@/lib/rewards/pilot";
import { pilotCustomerSchema } from "@/lib/rewards/pilot-model";
import { z } from "zod";
import { orderReviewInput } from "@/lib/rewards/order-review-model";
import {
  orderReviewDetails,
  previewOrderReview,
  applyOrderReview,
} from "@/lib/rewards/order-review";
import { adjustmentInput } from "@/lib/rewards/adjustment-model";
import {
  pointAdjustmentStatus,
  activatePointAdjustments,
  previewPointAdjustment,
  applyPointAdjustment,
} from "@/lib/rewards/manual-adjustments";
import { assertPublicFormRateLimit } from "@/lib/security/memory-guards";
import { customerJson, customerReply } from "@/lib/customer/api";
import { AppError } from "@/lib/errors/app-error";
import {
  operationsRewardView,
  updateRewardSettings,
  reconcileDueRewards,
} from "@/lib/rewards/service";
import { previewOpening, applyOpening } from "@/lib/rewards/store";
import { syncRewardOrders, reviewRewardOrder } from "@/lib/rewards/sync";
import {
  rewardTargetSchema,
  ledgerCursorSchema,
  couponCursorSchema,
  rewardSourceCursorSchema,
} from "@/lib/rewards/operations-model";
import {
  listRewardCustomers,
  rewardCustomerDetail,
  rewardCustomerActivity,
  rewardCustomerCoupons,
  rewardCustomerSources,
} from "@/lib/rewards/operations-report";
export const runtime = "nodejs";
export const maxDuration = 60;
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("invitation_status") }).strict(),
  z
    .object({
      op: z.literal("invitation_preview"),
      input: invitationAutomationInput,
    })
    .strict(),
  z
    .object({
      op: z.literal("invitation_enable"),
      input: invitationAutomationInput,
      confirm: z.literal(true),
    })
    .strict(),
  z.object({ op: z.literal("invitation_pause") }).strict(),
  z.object({ op: z.literal("invitation_process") }).strict(),
  z.object({ op: z.literal("rollout_status") }).strict(),
  z
    .object({
      op: z.literal("rollout_begin"),
      businessHoldPaise: z
        .number()
        .int()
        .min(10000)
        .max(100000000)
        .default(2500000),
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("rollout_scan"),
      after: z.string().max(2048).nullable().default(null),
    })
    .strict(),
  z.object({ op: z.literal("rollout_process") }).strict(),
  z
    .object({
      op: z.literal("rollout_report"),
      filter: z.enum(["all", "contacts", "held", "errors"]).default("all"),
      after: z.string().max(128).nullable().default(null),
    })
    .strict(),
  z
    .object({
      op: z.literal("zero_customers"),
      after: z.string().uuid().nullable().default(null),
    })
    .strict(),
  z
    .object({ op: z.literal("zero_preview"), accountId: z.string().uuid() })
    .strict(),
  z
    .object({
      op: z.literal("zero_apply"),
      accountId: z.string().uuid(),
      customer: pilotCustomerSchema,
      id: z.string().uuid(),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("order_review_details"),
      customerId: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
      orderId: z.string().regex(/^gid:\/\/shopify\/Order\/\d+$/),
    })
    .strict(),
  z
    .object({ op: z.literal("order_review_preview"), input: orderReviewInput })
    .strict(),
  z
    .object({
      op: z.literal("order_review_apply"),
      input: orderReviewInput,
      token: z.string().min(20).max(2048),
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("sources"),
      customerId: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
      before: rewardSourceCursorSchema.nullable().default(null),
    })
    .strict(),
  z.object({ op: z.literal("adjustment_status") }).strict(),
  z
    .object({ op: z.literal("adjustment_setup"), confirm: z.literal(true) })
    .strict(),
  z
    .object({ op: z.literal("adjustment_preview"), input: adjustmentInput })
    .strict(),
  z
    .object({
      op: z.literal("adjustment_apply"),
      input: adjustmentInput,
      token: z.string().min(20).max(2048),
      confirm: z.literal(true),
    })
    .strict(),
  z.object({ op: z.literal("status") }).strict(),
  z
    .object({
      op: z.literal("customers"),
      query: z.string().trim().max(120).default(""),
      page: z.number().int().min(0).max(10000).default(0),
    })
    .strict(),
  z.object({ op: z.literal("customer"), target: rewardTargetSchema }).strict(),
  z
    .object({
      op: z.literal("activity"),
      customerId: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
      before: ledgerCursorSchema.nullable().default(null),
    })
    .strict(),
  z
    .object({
      op: z.literal("coupons"),
      customerId: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
      before: couponCursorSchema.nullable().default(null),
    })
    .strict(),
  z
    .object({
      op: z.literal("settings"),
      enabled: z.boolean(),
      collection: z
        .string()
        .regex(/^gid:\/\/shopify\/Collection\/\d+$/)
        .nullable()
        .optional(),
    })
    .strict(),
  z.object({ op: z.literal("sync") }).strict(),
  z.object({ op: z.literal("reconcile") }).strict(),
  z.object({ op: z.literal("preview") }).strict(),
  z
    .object({
      op: z.literal("apply"),
      id: z.string().uuid(),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("review"),
      id: z.string().regex(/^gid:\/\/shopify\/Order\/\d+$/),
      version: z.string().datetime(),
      eligiblePaise: z.number().int().min(0).max(10000000000).nullable(),
      reason: z.string().trim().min(8).max(500),
    })
    .strict(),
]);
async function handle(request: Request) {
  try {
    assertPublicFormRateLimit({
      ip:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown",
      formKey: "rewards-operations",
      limit: 180,
      windowMs: 60000,
    });
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin)
      return customerReply(
        { ok: false, message: "Use GYVFT Operations." },
        403,
      );
    const body = command.parse(await customerJson(request, 4096));
    if (body.op === "invitation_status")
      return customerReply({
        ok: true,
        result: await rolloutInvitationStatus(),
      });
    if (body.op === "invitation_preview")
      return customerReply({
        ok: true,
        result: await rolloutInvitationPreview(body.input),
      });
    if (body.op === "invitation_enable")
      return customerReply({
        ok: true,
        result: await enableRolloutInvitations(body.input),
      });
    if (body.op === "invitation_pause")
      return customerReply({
        ok: true,
        result: await pauseRolloutInvitations(),
      });
    if (body.op === "invitation_process")
      return customerReply({
        ok: true,
        result: await processRolloutInvitations(),
      });
    if (body.op === "rollout_status")
      return customerReply({ ok: true, result: await clientRolloutStatus() });
    if (body.op === "rollout_begin")
      return customerReply({
        ok: true,
        result: await beginClientRollout({
          businessHoldPaise: body.businessHoldPaise,
        }),
      });
    if (body.op === "rollout_scan")
      return customerReply({
        ok: true,
        result: await scanClientRollout(body.after),
      });
    if (body.op === "rollout_process")
      return customerReply({ ok: true, result: await processClientRollout() });
    if (body.op === "rollout_report")
      return customerReply({
        ok: true,
        result: await clientRolloutReport(body.filter, body.after),
      });
    if (body.op === "zero_customers")
      return customerReply({
        ok: true,
        result: await zeroRewardCandidates(body.after),
      });
    if (body.op === "zero_preview")
      return customerReply({
        ok: true,
        result: await previewZeroRewardAccount(body.accountId),
      });
    if (body.op === "zero_apply")
      return customerReply({
        ok: true,
        result: await applyPilotCustomer(
          body.customer,
          body.id,
          body.fingerprint,
          body.accountId,
        ),
      });
    if (body.op === "order_review_details")
      return customerReply({
        ok: true,
        result: await orderReviewDetails(body.customerId, body.orderId),
      });
    if (body.op === "order_review_preview")
      return customerReply({
        ok: true,
        result: await previewOrderReview(body.input),
      });
    if (body.op === "order_review_apply")
      return customerReply({
        ok: true,
        result: await applyOrderReview(body.input, body.token),
      });
    if (body.op === "sources")
      return customerReply({
        ok: true,
        result: await rewardCustomerSources(body.customerId, body.before),
      });
    let result: unknown;
    if (body.op === "adjustment_status")
      return customerReply({ ok: true, result: await pointAdjustmentStatus() });
    if (body.op === "adjustment_setup")
      return customerReply({
        ok: true,
        result: await activatePointAdjustments(),
      });
    if (body.op === "adjustment_preview")
      return customerReply({
        ok: true,
        result: await previewPointAdjustment(body.input),
      });
    if (body.op === "adjustment_apply")
      return customerReply({
        ok: true,
        result: await applyPointAdjustment(body.input, body.token),
      });
    if (body.op === "customers")
      return customerReply({
        ok: true,
        result: await listRewardCustomers(body.query, body.page),
      });
    if (body.op === "customer")
      return customerReply({
        ok: true,
        result: await rewardCustomerDetail(body.target),
      });
    if (body.op === "activity")
      return customerReply({
        ok: true,
        result: await rewardCustomerActivity(body.customerId, body.before),
      });
    if (body.op === "coupons")
      return customerReply({
        ok: true,
        result: await rewardCustomerCoupons(body.customerId, body.before),
      });
    if (body.op === "status")
      return customerReply({ ok: true, ...(await operationsRewardView()) });
    if (body.op === "settings")
      result = await updateRewardSettings(body.enabled);
    if (body.op === "sync") result = await syncRewardOrders();
    if (body.op === "reconcile") result = await reconcileDueRewards();
    if (body.op === "preview") result = await previewOpening();
    if (body.op === "apply")
      result = await applyOpening(body.id, body.fingerprint);
    if (body.op === "review")
      result = await reviewRewardOrder(
        body.id,
        body.version,
        body.eligiblePaise,
        body.reason,
      );
    return customerReply({
      ok: true,
      result,
      ...(await operationsRewardView()),
    });
  } catch (error) {
    return customerReply(
      {
        ok: false,
        message:
          error instanceof AppError
            ? error.message
            : error instanceof z.ZodError
              ? "Check the required fields."
              : "Rewards could not complete. No provider error or private data is exposed.",
      },
      error instanceof AppError
        ? error.status
        : error instanceof z.ZodError
          ? 400
          : 503,
    );
  }
}

export const POST = operationsHandler("rewards", handle);
