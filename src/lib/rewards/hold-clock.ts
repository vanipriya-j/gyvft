import { dayMs, rewardsPolicy } from "./policy";
/** Legacy credits keep their original payment clock. New delivery-based credits wait for evidence. */
export function rewardHoldStart(order: Record<string, unknown>): Date | null {
  const v =
    order.hold_basis === "delivery"
      ? order.delivered_at
      : order.paid_at || order.updated_at;
  return v ? new Date(String(v)) : null;
}
export function rewardAvailableAt(order: Record<string, unknown>): Date | null {
  const start = rewardHoldStart(order);
  return start
    ? new Date(start.getTime() + rewardsPolicy.holdDays * dayMs)
    : null;
}
// to_jsonb keeps the application compatible before the explicitly approved migration.
export const rewardHoldSql = (alias: string) =>
  `CASE WHEN to_jsonb(${alias})->>'hold_basis'='delivery' THEN (to_jsonb(${alias})->>'delivered_at')::timestamptz ELSE COALESCE(${alias}.paid_at,${alias}.updated_at) END`;
export const rewardMatureSql = (alias: string) =>
  `COALESCE((${rewardHoldSql(alias)})<=now()-interval '14 days',false)`;
