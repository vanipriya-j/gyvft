import "server-only";
import type { Sql } from "postgres";
import { AppError } from "@/lib/errors/app-error";
import { rewardsPolicy } from "./policy";
import { rewardMatureSql, rewardAvailableAt } from "./hold-clock";
import type {
  RewardPerson,
  RewardExplanation,
  RewardSourcePage,
} from "./operations-model";

// Calculation window precedes pagination: fractional rupees carry across all
// mature authorised orders, matching the earning engine, including old pages.
const facts = `WITH facts AS (
 SELECT o.*,o.id LIKE 'gyvft://points/%' AS manual,
 CASE WHEN o.customer_id IS DISTINCT FROM $1 OR classification='excluded' THEN 0 WHEN reviewed_version=updated_at THEN COALESCE(reviewed_paise,0) WHEN classification='d2c' THEN eligible_paise ELSE 0 END AS eligible,
 ${rewardMatureSql("o")} AS mature,reviewed_version IS NOT DISTINCT FROM updated_at AS reviewed_current,
 COALESCE(l.earned,0) AS earned,COALESCE(l.spent,0) AS spent,COALESCE(l.held,0) AS held,COALESCE(l.expired,0) AS expired,
 LEAST(COALESCE((to_jsonb(l)->>'removed')::int,0),GREATEST(0,COALESCE(l.earned-l.spent-l.held-l.expired,0))) AS removed,
 l.available_at,l.expires_at,
 CASE WHEN o.id LIKE 'gyvft://points/%' THEN (SELECT detail FROM gyvft_reward_ledger j WHERE j.customer_id=o.customer_id AND j.kind='manual-add' AND j.reference=substring(o.id from 16) ORDER BY j.id LIMIT 1) WHEN reviewed_version=updated_at THEN COALESCE((SELECT detail FROM gyvft_reward_ledger j WHERE j.customer_id=o.customer_id AND j.kind='review' AND j.reference=o.id ORDER BY j.id DESC LIMIT 1),o.reason) ELSE o.reason END AS source_reason
 FROM gyvft_reward_orders o LEFT JOIN gyvft_reward_lots l ON l.order_id=o.id AND l.customer_id=$1
 WHERE o.customer_id=$1 OR l.customer_id=$1
),basis AS (SELECT *,CASE WHEN NOT manual AND authorised AND mature THEN eligible ELSE 0 END AS native_basis,CASE WHEN NOT manual AND authorised AND NOT mature THEN eligible ELSE 0 END AS pending_basis FROM facts),
calculated AS (SELECT *,sum(native_basis) OVER(ORDER BY created_at,id ROWS UNBOUNDED PRECEDING) AS running,sum(pending_basis) OVER(ORDER BY created_at,id ROWS UNBOUNDED PRECEDING) AS pending_running,(sum(native_basis) OVER()) % ${rewardsPolicy.paisePerPoint} AS mature_carry FROM basis)`;
const n = (v: unknown) => {
  const value = Number(v ?? 0);
  if (!Number.isSafeInteger(value))
    throw new AppError(
      "INTERNAL_ERROR",
      "Rewards report exceeds supported range.",
    );
  return value;
};
const at = (v: unknown) =>
  v ? (v instanceof Date ? v : new Date(String(v))).toISOString() : null;
export async function rewardSources(
  tx: Sql,
  id: string,
  before: RewardSourcePage["next"] = null,
): Promise<RewardSourcePage> {
  const rows = await tx.unsafe(
    facts +
      ` SELECT *,floor(running/${rewardsPolicy.paisePerPoint})-floor((running-native_basis)/${rewardsPolicy.paisePerPoint}) AS expected, floor((pending_running+mature_carry)/${rewardsPolicy.paisePerPoint})-floor((pending_running-pending_basis+mature_carry)/${rewardsPolicy.paisePerPoint}) AS pending_points,
 to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
 FROM calculated WHERE ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::text)) ORDER BY created_at DESC,id DESC LIMIT 26`,
    [id, before?.at ?? null, before?.id ?? null],
  );
  const entries = rows.slice(0, 25).map((r) => {
    const expected = r.manual ? n(r.earned) : n(r.expected);
    const status = r.manual
      ? "Manually added"
      : r.classification === "excluded"
        ? "Excluded"
        : r.classification === "review" && !r.reviewed_current
          ? "Needs review"
          : r.classification === "review" &&
              r.reviewed_current &&
              n(r.eligible) === 0
            ? "Not eligible"
            : !r.authorised
              ? "Awaiting approval"
              : !r.mature
                ? r.hold_basis === "delivery" && !r.delivered_at
                  ? "Awaiting delivery confirmation"
                  : "14-day hold"
                : n(r.earned) !== expected
                  ? "Recalculation due"
                  : "Credited";
    return {
      canReview:
        !r.manual && ["Needs review", "Awaiting approval"].includes(status),
      id: String(r.id),
      manual: !!r.manual,
      createdAt: at(r.created_at)!,
      eligiblePaise:
        r.classification === "review" && !r.reviewed_current
          ? null
          : n(r.eligible),
      earned: n(r.earned),
      expected,
      pending: n(r.pending_points),
      carryInPaise: n(
        (BigInt(String(r.running)) - BigInt(String(r.native_basis))) %
          BigInt(rewardsPolicy.paisePerPoint),
      ),
      carryOutPaise: n(
        BigInt(String(r.running)) % BigInt(rewardsPolicy.paisePerPoint),
      ),
      status,
      reason: String(r.source_reason || r.reason),
      availableAt:
        r.hold_basis === "delivery" && !r.delivered_at
          ? null
          : at(r.available_at) ||
            (!r.manual ? rewardAvailableAt(r)?.toISOString() || null : null),
      expiresAt:
        r.hold_basis === "delivery" && !r.delivered_at
          ? null
          : at(r.expires_at),
      used: n(r.spent),
      reserved: n(r.held),
      expired: n(r.expired),
      removed: n(r.removed),
    };
  });
  return {
    entries,
    next:
      rows.length > 25
        ? { at: String(rows[24].cursor_at), id: String(rows[24].id) }
        : null,
  };
}
export async function rewardExplanation(
  tx: Sql,
  person: RewardPerson,
): Promise<RewardExplanation> {
  const [settings] =
    await tx`SELECT enabled,last_sync_at FROM gyvft_reward_settings WHERE id=true`;
  const base = {
    lastOrderSyncAt: at(settings?.last_sync_at),
    programmeEnabled: !!settings?.enabled,
    paisePerPoint: rewardsPolicy.paisePerPoint,
    holdDays: rewardsPolicy.holdDays,
  };
  if (!person.walletId)
    return {
      ...base,
      orderCount: 0,
      orderEarned: 0,
      manualAdded: 0,
      removed: 0,
      expectedOrderPoints: 0,
      reasons: [
        "No rewards wallet is linked to this account yet. No order points have been recorded for it.",
      ],
      sources: { entries: [], next: null },
    };
  const [r] = await tx.unsafe(
    facts +
      ` SELECT count(*) FILTER(WHERE NOT manual)::int AS orders,
 COALESCE(sum(earned) FILTER(WHERE NOT manual),0) AS order_earned,COALESCE(sum(earned) FILTER(WHERE manual),0) AS manual_added,
 COALESCE(sum(removed),0) AS removed,COALESCE(sum(native_basis),0) AS mature_paise,
 count(*) FILTER(WHERE NOT manual AND classification='excluded')::int AS excluded,
 count(*) FILTER(WHERE NOT manual AND classification='review' AND reviewed_version IS DISTINCT FROM updated_at)::int AS review,
 count(*) FILTER(WHERE NOT manual AND classification!='excluded' AND NOT authorised)::int AS approval,
 count(*) FILTER(WHERE NOT manual AND authorised AND eligible>0 AND NOT mature)::int AS pending
 FROM calculated`,
    [person.walletId],
  );
  const reasons: string[] = [],
    balances = person.balances,
    orderCount = n(r.orders),
    orderEarned = n(r.order_earned),
    manualAdded = n(r.manual_added),
    removed = n(r.removed),
    expectedOrderPoints = Math.floor(
      n(r.mature_paise) / rewardsPolicy.paisePerPoint,
    );
  if (!orderCount && !manualAdded)
    reasons.push(
      "No orders have been imported into this wallet. An Aarla purchase total does not itself credit points.",
    );
  if (n(r.approval))
    reasons.push(
      `${n(r.approval)} imported ${n(r.approval) === 1 ? "order is" : "orders are"} awaiting allocation approval.`,
    );
  if (n(r.review))
    reasons.push(
      `${n(r.review)} ${n(r.review) === 1 ? "order needs" : "orders need"} review before they can earn points.`,
    );
  if (n(r.excluded))
    reasons.push(
      `${n(r.excluded)} ${n(r.excluded) === 1 ? "order is excluded. Its recorded reason appears" : "orders are excluded. Their recorded reasons appear"} below.`,
    );
  if (n(r.pending))
    reasons.push(
      `${n(r.pending)} ${n(r.pending) === 1 ? "order is" : "orders are"} awaiting confirmed delivery or the end of the ${rewardsPolicy.holdDays}-day hold.`,
    );
  if (n(r.mature_paise) > 0 && !expectedOrderPoints)
    reasons.push(
      "Approved eligible spend is below ₹50. Fractions carry forward until a whole point is earned.",
    );
  if (balances.updateDue || orderEarned !== expectedOrderPoints)
    reasons.push(
      "The saved order balance needs recalculation. Viewing this explanation does not change it.",
    );
  if (!balances.available) {
    if (balances.reserved)
      reasons.push(`${balances.reserved} points are reserved for checkout.`);
    if (balances.spent)
      reasons.push(`${balances.spent} points have already been used.`);
    if (balances.expired)
      reasons.push(`${balances.expired} points have expired.`);
    if (removed) reasons.push(`${removed} points were manually removed.`);
    if (balances.debt)
      reasons.push(
        `There is a ${balances.debt}-point adjustment debt after earning changes.`,
      );
    if (!reasons.length)
      reasons.push(
        "No whole points are available from the eligible merchandise recorded so far. Review the order amounts below.",
      );
  }
  return {
    ...base,
    orderCount,
    orderEarned,
    manualAdded,
    removed,
    expectedOrderPoints,
    reasons,
    sources: await rewardSources(tx, person.walletId),
  };
}
