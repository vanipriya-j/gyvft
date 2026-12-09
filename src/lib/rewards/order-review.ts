import "server-only";
import { rewardAvailableAt, rewardHoldSql } from "./hold-clock";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Sql } from "postgres";
import { z } from "zod";
import { getSql, withTransaction } from "@/lib/database/client";
import { operationsValueKey } from "@/lib/security/operations-values";
import { isDemoAccount } from "@/lib/customer/demo-accounts";
import {
  REWARD_ORDER_FIELDS,
  rewardsShopify,
  rewardOrderFact,
  type RawRewardOrder,
} from "@/services/shopify/rewards";
import { classifyOrder, paise, rewardsPolicy, wholePoints } from "./policy";
import {
  fingerprint,
  lockWallet,
  reconcileEarnings,
  rewardConflict,
  rewardJournal,
  walletTotals,
} from "./store";
import {
  orderReviewInput,
  type OrderReviewInput,
  type OrderReviewDetails,
  type OrderReviewPreview,
} from "./order-review-model";

export const REWARD_REVIEW_ORDER =
  `query GYVFTRewardReviewOrder($id:ID!) { order(id:$id) { name currentSubtotalPriceSet { shopMoney { amount currencyCode } } lineItems(first:20) { nodes { id title } } ...GYVFTRewardOrder } }` +
  REWARD_ORDER_FIELDS;
type ReviewOrder = Omit<RawRewardOrder, "lineItems"> & {
  name: string;
  currentSubtotalPriceSet?: {
    shopMoney: { amount: string; currencyCode: string };
  } | null;
  lineItems: Omit<RawRewardOrder["lineItems"], "nodes"> & {
    nodes: (RawRewardOrder["lineItems"]["nodes"][number] & { title: string })[];
  };
};
async function providerOrder(id: string) {
  const result = await rewardsShopify<{ order: ReviewOrder | null }>(
    REWARD_REVIEW_ORDER,
    { id },
  );
  if (!result.order || result.order.id !== id)
    throw rewardConflict(
      "This order could not be loaded from Aarla. Retry without changing points.",
    );
  return result.order;
}
async function storedOrder(tx: Sql, customer: string, id: string) {
  const [wallet] =
    await tx`SELECT w.*,a.is_active FROM gyvft_reward_wallets w LEFT JOIN gyvft_customer_accounts a ON a.id=w.account_id WHERE w.customer_id=${customer}`;
  if (
    !wallet ||
    wallet.is_active === false ||
    (wallet.account_id && isDemoAccount(String(wallet.account_id)))
  )
    throw rewardConflict("Choose an active, non-sample rewards wallet.");
  const [order] =
    await tx`SELECT * FROM gyvft_reward_orders WHERE id=${id} AND customer_id=${customer}`;
  if (!order)
    throw rewardConflict(
      "This order does not belong to the selected rewards wallet.",
    );
  return order;
}
function evidence(raw: ReviewOrder, customer: string) {
  const fact = rewardOrderFact(raw);
  if (fact.customer !== customer)
    throw rewardConflict(
      "The Shopify customer for this order changed. Operations must resolve ownership first.",
    );
  return { fact, policy: classifyOrder(fact), hash: fingerprint(fact) };
}
export async function orderReviewDetails(
  customer: string,
  id: string,
): Promise<OrderReviewDetails> {
  const stored = await withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ,READ ONLY`;
    return storedOrder(tx, customer, id);
  });
  const raw = await providerOrder(id),
    { fact, policy, hash } = evidence(raw, customer);
  return {
    orderId: id,
    customerId: customer,
    name: raw.name || id.split("/").at(-1)!,
    source: raw.sourceName,
    paymentStatus: raw.displayFinancialStatus,
    providerHash: hash,
    policyReason: policy.reason,
    blocked:
      policy.classification === "excluded" ||
      !fact.paid ||
      fact.currency !== "INR" ||
      !fact.paidAt,
    complete: fact.complete,
    originalPaise: raw.lineItems.nodes
      .filter((l) => !l.isGiftCard)
      .reduce((sum, l) => sum + paise(l.originalTotalSet.shopMoney.amount), 0),
    discountPaise: raw.lineItems.nodes
      .filter((l) => !l.isGiftCard)
      .reduce(
        (sum, l) =>
          sum +
          l.discountAllocations.reduce(
            (a, d) => a + paise(d.allocatedAmountSet.shopMoney.amount),
            0,
          ),
        0,
      ),
    includedTaxPaise: raw.taxesIncluded
      ? raw.lineItems.nodes
          .filter((l) => !l.isGiftCard)
          .reduce(
            (sum, l) =>
              sum +
              l.taxLines.reduce(
                (a, t) => a + paise(t.priceSet.shopMoney.amount),
                0,
              ),
            0,
          )
      : 0,
    candidatePaise: fact.eligiblePaise,
    availableAt:
      rewardAvailableAt({ ...stored, paid_at: fact.paidAt })?.toISOString() ||
      null,
    authorised: !!stored.authorised,
    reviewed:
      !!stored.reviewed_version &&
      new Date(stored.reviewed_version).getTime() ===
        new Date(stored.updated_at).getTime(),
    ratePaise: rewardsPolicy.paisePerPoint,
    lines: raw.lineItems.nodes.map((l) => ({
      title: l.title,
      quantity: l.currentQuantity,
      originalPaise: paise(l.originalTotalSet.shopMoney.amount),
    })),
  };
}
async function pending(tx: Sql, id: string) {
  const [r] =
    await tx`SELECT COALESCE(sum(basis) FILTER(WHERE paid_time IS NULL OR paid_time>now()-interval '14 days'),0) AS pending,COALESCE(sum(basis) FILTER(WHERE paid_time<=now()-interval '14 days'),0) AS mature FROM (SELECT ${tx.unsafe(rewardHoldSql("o"))} AS paid_time,CASE WHEN classification='excluded' THEN 0 WHEN reviewed_version=updated_at THEN COALESCE(reviewed_paise,0) WHEN classification='d2c' THEN eligible_paise ELSE 0 END AS basis FROM gyvft_reward_orders o WHERE customer_id=${id} AND authorised) q`;
  return wholePoints(
    Number(r.pending),
    wholePoints(Number(r.mature)).carryPaise,
  ).points;
}
async function snapshot(tx: Sql, id: string) {
  const [r] =
    await tx`SELECT (SELECT jsonb_agg(jsonb_build_array(id,updated_at::text,snapshot_hash,authorised,reviewed_paise,reviewed_version::text) ORDER BY id) FROM gyvft_reward_orders WHERE customer_id=${id}) orders,(SELECT jsonb_agg(jsonb_build_array(order_id,earned,spent,held,expired,COALESCE((to_jsonb(l)->>'removed')::int,0),available_at::text,expires_at::text) ORDER BY order_id) FROM gyvft_reward_lots l WHERE customer_id=${id}) lots,(SELECT jsonb_agg(jsonb_build_array(id,state,points) ORDER BY id) FROM gyvft_reward_coupons WHERE customer_id=${id} AND state IN ('creating','active','uncertain')) coupons`;
  return fingerprint(r);
}
const inputHash = (i: OrderReviewInput) =>
  fingerprint({ ...i, requestId: undefined });
function sign(data: unknown) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return (
    body +
    "." +
    createHmac("sha256", operationsValueKey("gyvft:order-review:v1"))
      .update(body)
      .digest("base64url")
  );
}
function verify(token: string, i: OrderReviewInput) {
  try {
    const [body, mac, ...rest] = token.split("."),
      expected = createHmac(
        "sha256",
        operationsValueKey("gyvft:order-review:v1"),
      )
        .update(body)
        .digest(),
      actual = Buffer.from(mac || "", "base64url");
    if (
      rest.length ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    )
      throw Error();
    const result = z
      .object({
        requestId: z.string().uuid(),
        input: z.string(),
        snapshot: z.string(),
        expires: z.number(),
        policy: z.string(),
      })
      .strict()
      .parse(JSON.parse(Buffer.from(body, "base64url").toString()));
    if (
      result.requestId !== i.requestId ||
      result.input !== inputHash(i) ||
      result.expires < Date.now() ||
      result.policy !== fingerprint(rewardsPolicy)
    )
      throw Error();
    return result;
  } catch {
    throw rewardConflict(
      "The review preview changed or expired. Preview this order again.",
    );
  }
}
async function baseline(tx: Sql, i: OrderReviewInput) {
  await tx`SELECT id FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
  await storedOrder(tx, i.customerId, i.orderId);
  await lockWallet(tx, i.customerId);
  await reconcileEarnings(tx, i.customerId);
  return {
    balance: await walletTotals(tx, i.customerId),
    pending: await pending(tx, i.customerId),
    snapshot: await snapshot(tx, i.customerId),
  };
}
async function applyDecision(tx: Sql, i: OrderReviewInput, raw: ReviewOrder) {
  const { fact, policy, hash } = evidence(raw, i.customerId);
  if (hash !== i.providerHash)
    throw rewardConflict(
      "Aarla changed this order. Reload its details before reviewing.",
    );
  if (
    i.decision === "retail" &&
    (policy.classification === "excluded" ||
      !fact.paid ||
      fact.currency !== "INR" ||
      !fact.paidAt)
  )
    throw rewardConflict(
      "This order cannot be approved as retail rewards under the current policy.",
    );
  if (
    i.decision === "retail" &&
    (i.eligiblePaise <= 0 ||
      i.eligiblePaise >
        (fact.complete
          ? fact.eligiblePaise
          : raw.currentSubtotalPriceSet?.shopMoney.currencyCode === "INR"
            ? paise(raw.currentSubtotalPriceSet.shopMoney.amount)
            : fact.eligiblePaise))
  )
    throw rewardConflict(
      "Confirm a positive eligible amount no higher than the merchandise amount shown.",
    );
  if (i.decision === "exclude" && i.eligiblePaise !== 0)
    throw rewardConflict("An excluded order must have zero eligible spend.");
  await tx`UPDATE gyvft_reward_orders SET paid_at=${fact.paidAt},updated_at=${fact.updatedAt},classification=${policy.classification},reason=${policy.reason},eligible_paise=${policy.eligiblePaise},codes=${fact.codes},snapshot_hash=${hash},reviewed_paise=${i.eligiblePaise},reviewed_version=${fact.updatedAt},authorised=true,authorised_at=COALESCE(authorised_at,now()) WHERE id=${i.orderId} AND customer_id=${i.customerId}`;
  await reconcileEarnings(tx, i.customerId);
}
class PreviewRollback extends Error {
  constructor(public result: OrderReviewPreview) {
    super("Review preview rollback");
  }
}
export async function previewOrderReview(rawInput: unknown) {
  const i = orderReviewInput.parse(rawInput),
    raw = await providerOrder(i.orderId);
  try {
    await withTransaction(async (tx) => {
      const before = await baseline(tx, i);
      const [earnedBefore] =
        await tx`SELECT COALESCE(sum(earned),0)::int AS points FROM gyvft_reward_lots WHERE customer_id=${i.customerId}`;
      await applyDecision(tx, i, raw);
      const after = await walletTotals(tx, i.customerId),
        afterPending = await pending(tx, i.customerId);
      const [earnedAfter] =
        await tx`SELECT COALESCE(sum(earned),0)::int AS points FROM gyvft_reward_lots WHERE customer_id=${i.customerId}`;
      throw new PreviewRollback({
        token: sign({
          requestId: i.requestId,
          input: inputHash(i),
          snapshot: before.snapshot,
          expires: Date.now() + 10 * 60000,
          policy: fingerprint(rewardsPolicy),
        }),
        beforeAvailable: before.balance.available,
        afterAvailable: after.available,
        beforePending: before.pending,
        afterPending,
        earnedChange: Number(earnedAfter.points) - Number(earnedBefore.points),
        debt: after.debt,
        decision: i.decision,
        eligiblePaise: i.eligiblePaise,
        availableAt:
          rewardAvailableAt(
            await storedOrder(tx, i.customerId, i.orderId),
          )?.toISOString() || null,
      });
    });
  } catch (e) {
    if (e instanceof PreviewRollback) return e.result;
    throw e;
  }
  throw Error("Preview did not complete");
}
async function receipt(tx: Sql, i: OrderReviewInput) {
  const [row] =
    await tx`SELECT * FROM gyvft_reward_imports WHERE id=${i.requestId}::uuid`;
  if (!row) return null;
  if (
    row.state !== "applied" ||
    row.fingerprint !== inputHash(i) ||
    row.order_ids.length !== 1 ||
    row.order_ids[0] !== i.orderId
  )
    throw rewardConflict(
      "This review reference was used for a different action.",
    );
  return {
    message:
      "This order review was already applied. No points were awarded twice.",
    alreadyApplied: true,
    points: Number(row.points),
  };
}
export async function applyOrderReview(rawInput: unknown, token: string) {
  const i = orderReviewInput.parse(rawInput);
  const prior = await receipt(getSql(), i);
  if (prior) return prior;
  const approved = verify(token, i),
    raw = await providerOrder(i.orderId);
  return withTransaction(async (tx) => {
    await tx`SELECT id FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
    const repeat = await receipt(tx, i);
    if (repeat) return repeat;
    const before = await baseline(tx, i);
    if (before.snapshot !== approved.snapshot)
      throw rewardConflict(
        "The wallet or order changed. Preview this review again.",
      );
    await applyDecision(tx, i, raw);
    const after = await walletTotals(tx, i.customerId),
      points = after.available - before.balance.available;
    await rewardJournal(
      tx,
      i.customerId,
      "review",
      0,
      i.orderId,
      `${i.decision === "retail" ? "Retail approved" : "Excluded from rewards"} · ${i.reason}`,
    );
    await rewardJournal(
      tx,
      i.customerId,
      "order-review-apply",
      points,
      i.requestId,
      `${raw.name || i.orderId} · ${i.decision === "retail" ? "Order rewards approved" : "Order excluded"} · ${i.reason}`,
    );
    await tx`INSERT INTO gyvft_reward_imports(id,state,fingerprint,order_ids,order_count,points,applied_at) VALUES(${i.requestId}::uuid,'applied',${inputHash(i)},${[i.orderId]},1,${points},now())`;
    return {
      message:
        i.decision === "retail"
          ? "Order approved and allocated. Its points follow the recorded hold and expiry rules."
          : "Order excluded from rewards. The reason is saved.",
      alreadyApplied: false,
      points,
    };
  });
}
