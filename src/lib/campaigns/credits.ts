import "server-only";
import type { Sql } from "postgres";
import { campaignStorageReady } from "./storage";
import { lockWallet, rewardJournal } from "@/lib/rewards/store";
import { fingerprint } from "@/lib/rewards/store";
import { manualRewardSourcePrefix } from "@/lib/rewards/adjustment-model";
import { isDemoAccount } from "@/lib/customer/demo-accounts";

/** Caller owns the transaction. Never links a wallet by an email-only match. */
export async function claimCampaignPoints(tx: Sql, accountId: string) {
  if (isDemoAccount(accountId) || !(await campaignStorageReady(tx))) return 0;
  const [wallet] =
    await tx`SELECT w.customer_id FROM gyvft_reward_wallets w JOIN gyvft_customer_accounts a ON a.id=w.account_id WHERE a.id=${accountId}::uuid AND a.is_active AND w.email=a.email`;
  if (!wallet) return 0;
  const customerId = String(wallet.customer_id);
  await lockWallet(tx, customerId);
  const grants =
    await tx`SELECT r.*,c.name FROM gyvft_campaign_recipients r JOIN gyvft_customer_campaigns c ON c.id=r.campaign_id JOIN gyvft_customer_accounts a ON a.id=r.account_id WHERE r.account_id=${accountId}::uuid AND r.recipient=a.email AND a.is_active AND r.credited_at IS NULL AND r.skipped_at IS NULL AND r.expires_at>now() AND c.frozen_at IS NOT NULL AND c.state<>'cancelled' ORDER BY r.id FOR UPDATE OF r`;
  for (const grant of grants) {
    const source = manualRewardSourcePrefix + grant.id;
    const reason = `Campaign: ${grant.name}`;
    await tx`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,authorised,authorised_at,snapshot_hash,is_historical) VALUES(${source},${customerId},${grant.recipient},${grant.allocated_at},${grant.allocated_at},${grant.allocated_at},'excluded',${reason},0,true,now(),${fingerprint({ campaign: grant.campaign_id, account: accountId, points: grant.points })},false)`;
    await tx`INSERT INTO gyvft_reward_lots(order_id,customer_id,earned,available_at,expires_at) VALUES(${source},${customerId},${grant.points},${grant.allocated_at},${grant.expires_at})`;
    await rewardJournal(
      tx,
      customerId,
      "manual-add",
      Number(grant.points),
      String(grant.id),
      reason,
    );
    await tx`UPDATE gyvft_campaign_recipients SET customer_id=${customerId},credited_at=now() WHERE id=${grant.id}::uuid`;
  }
  return grants.length;
}

export async function pendingCampaignBonuses(tx: Sql, accountId: string) {
  if (isDemoAccount(accountId) || !(await campaignStorageReady(tx))) return [];
  return tx<
    { name: string; points: number; expires_at: string }[]
  >`SELECT c.name,r.points,r.expires_at FROM gyvft_campaign_recipients r JOIN gyvft_customer_campaigns c ON c.id=r.campaign_id JOIN gyvft_customer_accounts a ON a.id=r.account_id WHERE r.account_id=${accountId}::uuid AND a.is_active AND r.recipient=a.email AND r.credited_at IS NULL AND r.skipped_at IS NULL AND r.expires_at>now() AND c.state<>'cancelled' ORDER BY r.expires_at,r.id`;
}
