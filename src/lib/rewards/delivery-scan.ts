import "server-only";
import { getSql, withTransaction } from "@/lib/database/client";
import { rewardsShopify } from "@/services/shopify/rewards";
import {
  ROLLOUT_ORDER_NODES,
  type RolloutOrder,
} from "./client-rollout-source";
import { rolloutOrderDecision } from "./client-order-policy";
import {
  lockWallet,
  reconcileEarnings,
  rewardSettings,
  fingerprint,
} from "./store";
export async function refreshDeliveryHolds(budgetMs = 15000) {
  const started = Date.now();
  let checked = 0;
  const settings = await rewardSettings(),
    policy = {
      businessHoldPaise: Number(settings.business_hold_paise || 2500000),
    };
  while (Date.now() - started < budgetMs && checked < 300) {
    const rows =
      await getSql()`SELECT o.id,o.customer_id FROM gyvft_reward_orders o LEFT JOIN gyvft_reward_lots l ON l.order_id=o.id WHERE o.hold_basis='delivery' AND o.authorised AND (o.classification='d2c' OR (o.classification='review' AND o.reviewed_version=o.updated_at))
   AND (o.delivered_at IS NULL OR l.available_at>now() OR l.last_calculated_at<l.available_at)
   AND (o.delivery_checked_at IS NULL OR o.delivery_checked_at<now()-interval '20 hours')
   ORDER BY o.delivery_checked_at NULLS FIRST,o.id LIMIT 5`;
    if (!rows.length) break;
    const result = await rewardsShopify<{ nodes: (RolloutOrder | null)[] }>(
      ROLLOUT_ORDER_NODES,
      { ids: rows.map((r) => String(r.id)) },
    );
    const byId = new Map(
      result.nodes.filter((o): o is RolloutOrder => !!o).map((o) => [o.id, o]),
    );
    await withTransaction(async (tx) => {
      await tx`SELECT id FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
      const customers = new Set<string>();
      for (const r of rows) {
        const o = byId.get(String(r.id));
        if (!o || o.customer?.id !== r.customer_id) {
          await tx`UPDATE gyvft_reward_orders SET delivered_at=NULL,delivery_source=NULL,delivery_checked_at=now(),reason='Delivery or customer identity could not be confirmed; held for review' WHERE id=${r.id}`;
          continue;
        }
        const [wallet] =
          await tx`SELECT email,account_id,verified_at FROM gyvft_reward_wallets WHERE customer_id=${r.customer_id}`;
        if (
          wallet &&
          (wallet.account_id || wallet.verified_at) &&
          wallet.email !==
            (o.customer?.defaultEmailAddress?.emailAddress || "")
              .trim()
              .toLowerCase()
        ) {
          await tx`UPDATE gyvft_reward_orders SET delivered_at=NULL,delivery_source=NULL,delivery_checked_at=now(),reason='Customer email differs from the bound rewards wallet; held for review' WHERE id=${r.id}`;
          continue;
        }
        const decision = rolloutOrderDecision(o, policy),
          delivery = decision.delivery;
        const [prior] =
          await tx`SELECT * FROM gyvft_reward_orders WHERE id=${r.id} FOR UPDATE`;
        if (
          !prior ||
          new Date(prior.updated_at).getTime() >
            new Date(o.updatedAt).getTime() ||
          prior.classification === "excluded" ||
          (prior.classification === "review" &&
            (!prior.reviewed_version ||
              new Date(prior.reviewed_version).getTime() !==
                new Date(prior.updated_at).getTime()))
        ) {
          await tx`UPDATE gyvft_reward_orders SET delivery_checked_at=now() WHERE id=${r.id}`;
          continue;
        }
        if (
          prior?.reviewed_version &&
          new Date(prior.reviewed_version).getTime() !==
            new Date(o.updatedAt).getTime()
        ) {
          await tx`UPDATE gyvft_reward_orders SET delivered_at=NULL,delivery_source=NULL,delivery_checked_at=now(),reason='An owner-reviewed order changed; held for review' WHERE id=${r.id}`;
          continue;
        }
        await tx`UPDATE gyvft_reward_orders SET delivered_at=${delivery.at},delivery_source=${delivery.source},delivery_checked_at=now(),updated_at=${o.updatedAt},classification=${decision.classified.classification},reason=${decision.classified.reason},eligible_paise=${decision.classified.eligiblePaise},snapshot_hash=${fingerprint(decision.fact)} WHERE id=${r.id} AND customer_id=${r.customer_id} AND hold_basis='delivery'`;
        customers.add(String(r.customer_id));
      }
      for (const id of [...customers].sort()) {
        await lockWallet(tx, id);
        await reconcileEarnings(tx, id);
      }
    });
    checked += rows.length;
  }
  return { checked };
}
